package tasks

import (
	"context"
	"encoding/base64"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// imageMediaTypes are the formats the runner takes an image in.
var imageMediaTypes = []string{"image/png", "image/jpeg", "image/webp"}

// images downloads the images a message names, at most maxMessageImages, and
// answers them as the runner takes them. An image Dash refuses as invalid, or
// one the runner would not take, is left out and logged, so a message is never
// held back for good by an image that is gone. Any other failure is an error,
// and the message is tried again with the next poll.
func (p *messagePump) images(ctx context.Context, message dash.ChatMessage) ([]messageImage, error) {
	r := p.relay
	ids := message.ImageIDs[:min(len(message.ImageIDs), maxMessageImages)]
	if len(message.ImageIDs) > len(ids) {
		r.say("message %s names %d images, sending the first %d", message.ID, len(message.ImageIDs), maxMessageImages)
	}

	images := make([]messageImage, 0, len(ids))
	for _, id := range ids {
		var image dash.TaskImage
		err := r.call(ctx, false, func(call context.Context) (err error) {
			image, err = r.supervisor.Link.FetchTaskImage(call, r.taskID, r.claimID, id)
			return err
		})
		if err != nil && dash.RefusedAsInvalid(err) {
			r.say("leaving image %s out of message %s: %v", id, message.ID, err)
			continue
		}
		if err != nil {
			return nil, err
		}
		if !slices.Contains(imageMediaTypes, image.MediaType) {
			r.say("leaving image %s out of message %s: the runner does not take %q", id, message.ID, image.MediaType)
			continue
		}
		images = append(images, messageImage{MediaType: image.MediaType, Data: base64.StdEncoding.EncodeToString(image.Data)})
	}
	return images, nil
}
