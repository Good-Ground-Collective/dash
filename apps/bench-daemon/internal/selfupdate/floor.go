package selfupdate

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

type versionFloor struct {
	Version string `json:"version"`
	Digest  string `json:"sha256"`
}

func floorPath(executable string) string { return executable + ".version-floor" }

func readFloor(ctx context.Context, executable string, current Version, lock *os.File, syncMarker func(*os.File) error) (versionFloor, error) {
	path := floorPath(executable)
	marker, err := io.ReadAll(io.LimitReader(lock, 2))
	if err != nil {
		return versionFloor{}, fmt.Errorf("read enrollment marker: %w", err)
	}
	if len(marker) > 0 && !bytes.Equal(marker, []byte("1")) {
		return versionFloor{}, errors.New("invalid enrollment marker")
	}
	file, err := openFloorFile(ctx, path, false)
	if errors.Is(err, os.ErrNotExist) {
		if len(marker) != 0 {
			return versionFloor{}, errors.New("enrolled installation is missing its version floor")
		}
		binary, err := os.ReadFile(executable)
		if err != nil {
			return versionFloor{}, fmt.Errorf("read installed executable: %w", err)
		}
		digest := sha256.Sum256(binary)
		floor := versionFloor{Version: current.String(), Digest: hex.EncodeToString(digest[:])}
		if err := writeFloor(ctx, path, floor); err != nil {
			return versionFloor{}, err
		}
		if err := markEnrollment(ctx, lock, filepath.Dir(path), syncMarker); err != nil {
			return versionFloor{}, err
		}
		return floor, nil
	}
	if err != nil {
		return versionFloor{}, fmt.Errorf("read version floor: %w", err)
	}
	defer func() { _ = file.Close() }()
	content, err := io.ReadAll(io.LimitReader(file, 4097))
	if err != nil {
		return versionFloor{}, fmt.Errorf("read version floor: %w", err)
	}
	if len(content) > 4096 {
		return versionFloor{}, errors.New("invalid version floor")
	}
	var floor versionFloor
	if err := json.Unmarshal(content, &floor); err != nil {
		return versionFloor{}, fmt.Errorf("parse version floor: %w", err)
	}
	canonical, err := json.Marshal(floor)
	if err != nil || !bytes.Equal(content, canonical) {
		return versionFloor{}, errors.New("invalid version floor encoding")
	}
	version, valid := ParseVersion(floor.Version)
	digest, err := hex.DecodeString(floor.Digest)
	if !valid || version.String() != floor.Version || err != nil || len(digest) != sha256.Size || hex.EncodeToString(digest) != floor.Digest {
		return versionFloor{}, errors.New("invalid version floor")
	}
	if err := markEnrollment(ctx, lock, filepath.Dir(path), syncMarker); err != nil {
		return versionFloor{}, err
	}
	return floor, nil
}

func markEnrollment(ctx context.Context, lock *os.File, directory string, syncMarker func(*os.File) error) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if _, err := lock.WriteAt([]byte("1"), 0); err != nil {
		return fmt.Errorf("write enrollment marker: %w", err)
	}
	if err := syncMarker(lock); err != nil {
		return fmt.Errorf("sync enrollment marker: %w", err)
	}
	return syncDirectory(context.WithoutCancel(ctx), directory)
}

func writeFloor(ctx context.Context, path string, floor versionFloor) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	content, err := json.Marshal(floor)
	if err != nil {
		return fmt.Errorf("encode version floor: %w", err)
	}
	if err := replaceFile(path, content, 0o600, os.Rename); err != nil {
		return fmt.Errorf("persist version floor: %w", err)
	}
	return syncDirectory(context.WithoutCancel(ctx), filepath.Dir(path))
}

func syncDirectory(ctx context.Context, path string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	dir, err := os.Open(path)
	if err != nil {
		return fmt.Errorf("open installation directory: %w", err)
	}
	defer func() { _ = dir.Close() }()
	if err := dir.Sync(); err != nil {
		return fmt.Errorf("sync installation directory: %w", err)
	}
	return nil
}

func (f versionFloor) check(version Version, digest string) error {
	floor, _ := ParseVersion(f.Version)
	if version.Compare(floor) < 0 {
		return fmt.Errorf("release %s is below installed version floor %s", version, floor)
	}
	if version.Compare(floor) == 0 && digest != "" && digest != f.Digest {
		return fmt.Errorf("release %s differs from the reserved artifact", version)
	}
	return nil
}
