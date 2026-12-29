package sandbox

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

// layerReadLimit bounds how long one look at the images' layers may take.
const layerReadLimit = 2 * time.Minute

var errSizesUnknown = errors.New("the engine does not say how large its layers are")

// imageLayers are the layers of one image, the lowest first. Each is named by
// itself and all those under it, since that is what images share. upTo is the
// room the layers up to each one take, never more than they do as far as the
// engine tells, and the last is the size of the image.
type imageLayers struct {
	names []string
	upTo  []int64
}

// layerBook holds the layers of every image one clean-up has seen. An image
// that has gone since stays in it, so that no layer changes size as images go.
type layerBook map[string]imageLayers

// read adds the images the book does not hold, at two calls each, and answers
// those the engine still has.
func (l layerBook) read(ctx context.Context, engine docker.Engine, images []docker.ImageUsage) ([]docker.ImageUsage, error) {
	ctx, cancel := context.WithTimeout(ctx, layerReadLimit)
	defer cancel()

	var present []docker.ImageUsage
	for _, image := range images {
		if _, ok := l[image.ID]; !ok {
			layers, err := readLayers(ctx, engine, image)
			if errors.Is(err, docker.ErrNotFound) {
				continue
			}
			if err != nil {
				return nil, fmt.Errorf("image %s: %w", image.ID, err)
			}
			l[image.ID] = layers
		}
		present = append(present, image)
	}
	return present, nil
}

func readLayers(ctx context.Context, engine docker.Engine, image docker.ImageUsage) (imageLayers, error) {
	held, err := engine.InspectImage(ctx, image.ID)
	if err != nil {
		return imageLayers{}, err
	}
	steps, err := engine.ImageHistory(ctx, image.ID)
	if err != nil {
		return imageLayers{}, err
	}
	slices.Reverse(steps)
	upTo, err := roomUpTo(steps, len(held.Layers), image.Size)
	if err != nil {
		return imageLayers{}, err
	}

	names := make([]string, len(held.Layers))
	under := ""
	for i, layer := range held.Layers {
		sum := sha256.Sum256([]byte(under + " " + layer))
		under = hex.EncodeToString(sum[:])
		names[i] = under
	}
	return imageLayers{names: names, upTo: upTo}, nil
}

// roomUpTo answers the room that the layers of an image up to each one take,
// from the sizes of its build steps, the first first. A step of no size may or
// may not have made a layer, so where that leaves a choice the least is taken:
// what images share is then counted too often rather than left out. An engine
// that also keeps layers packed counts that in size alone, and it is spread
// over the layers by their own sizes.
func roomUpTo(steps []int64, layers int, size int64) ([]int64, error) {
	sums, emptyBefore := []int64{0}, []int{0}
	empty := 0
	for _, step := range steps {
		switch {
		case step < 0:
			return nil, errSizesUnknown
		case step == 0:
			empty++
			emptyBefore[len(emptyBefore)-1] = empty
		default:
			sums = append(sums, sums[len(sums)-1]+step)
			emptyBefore = append(emptyBefore, empty)
		}
	}
	filled := len(sums) - 1
	unpacked, emptyLayers := sums[filled], layers-filled
	if emptyLayers < 0 || emptyLayers > empty || size < 0 || (unpacked == 0) != (size == 0) {
		return nil, errSizesUnknown
	}

	size = max(size, unpacked)
	upTo := make([]int64, layers)
	for i := range upTo {
		count := i + 1
		least := max(0, count-emptyLayers)
		for least < min(count, filled) && !splits(least, count, emptyLayers, empty, emptyBefore) {
			least++
		}
		if unpacked > 0 {
			upTo[i] = int64(float64(sums[least]) / float64(unpacked) * float64(size))
		}
	}
	if layers > 0 {
		upTo[layers-1] = size
	}
	return upTo, nil
}

// splits says whether the first count layers can hold exactly filled layers
// that have a size, given the empty steps before and after them. emptyBefore
// is the empty steps before each step that has a size, and before the end.
func splits(filled, count, emptyLayers, empty int, emptyBefore []int) bool {
	below := count - filled
	passed := 0
	if filled > 0 {
		passed = emptyBefore[filled-1]
	}
	return below <= emptyBefore[filled] && emptyLayers-below <= empty-passed
}

// sizes answers the room each layer in the book takes by itself. An image that
// ends at a layer says exactly how much there is up to it. Elsewhere the least
// that any image says is taken.
func (l layerBook) sizes() map[string]int64 {
	upTo, whole := map[string]int64{}, map[string]int64{}
	for _, image := range l {
		for i, name := range image.names {
			if known, ok := upTo[name]; !ok || image.upTo[i] < known {
				upTo[name] = image.upTo[i]
			}
		}
		if last := len(image.names) - 1; last >= 0 {
			whole[image.names[last]] = max(whole[image.names[last]], image.upTo[last])
		}
	}
	maps.Copy(upTo, whole)

	sizes := map[string]int64{}
	for _, image := range l {
		var under int64
		for _, name := range image.names {
			reached := max(under, upTo[name])
			sizes[name] = reached - under
			under = reached
		}
	}
	return sizes
}

// heldRoom is the layers a set of images holds, each counted once.
type heldRoom struct {
	book    layerBook
	sizes   map[string]int64
	holders map[string]int
	total   int64
}

func (l layerBook) heldBy(images []docker.ImageUsage) heldRoom {
	room := heldRoom{book: l, sizes: l.sizes(), holders: map[string]int{}}
	for _, image := range images {
		for _, name := range l[image.ID].names {
			if room.holders[name] == 0 {
				room.total += room.sizes[name]
			}
			room.holders[name]++
		}
	}
	return room
}

// nextToGo answers which of removable, the least recently used first, to remove
// next, or nil when removing all of them would free nothing. It finds the layer
// that has gone unused longest and that only they hold, and answers the first
// that holds it. When several hold it, the others follow in later turns.
func (r heldRoom) nextToGo(removable []docker.ImageUsage) *docker.ImageUsage {
	seen := map[string]int{}
	for _, image := range removable {
		freed := ""
		for _, name := range r.book[image.ID].names {
			seen[name]++
			if seen[name] == r.holders[name] && r.sizes[name] > 0 && (freed == "" || r.holders[name] < r.holders[freed]) {
				freed = name
			}
		}
		if freed == "" {
			continue
		}
		first := slices.IndexFunc(removable, func(image docker.ImageUsage) bool { return slices.Contains(r.book[image.ID].names, freed) })
		return &removable[first]
	}
	return nil
}
