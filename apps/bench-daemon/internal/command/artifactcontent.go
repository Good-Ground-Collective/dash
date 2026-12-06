package command

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

// uploadTimeout is how long one artifact upload may take. It is longer than
// the 30 seconds the Daemon's HTTPClient allows a request, which heartbeats and
// every other call keep.
const uploadTimeout = 60 * time.Second

// artifactContent returns how the mailbox forwarder asks Dash for and uploads
// artifact content under reporter. The uploads go through a client of their own
// with the longer timeout that otherwise behaves as the bench's client does,
// and the key is read again for every call, as for every other request.
func (d *Daemon) artifactContent(bench pairedBench, reporter string) (mailbox.HasContentFunc, mailbox.UploadContentFunc, error) {
	uploading := http.Client{}
	if shared := d.benchHTTPClient(bench); shared != nil {
		uploading = *shared
	}
	uploading.Timeout = uploadTimeout

	client, err := dash.New(bench.settings.APIURL, &uploading)
	if err != nil {
		return nil, nil, fmt.Errorf("config file: %w", err)
	}

	has := func(ctx context.Context, sha256 string) (bool, error) {
		current, err := d.loadPairedBench(ctx)
		if err != nil {
			return false, err
		}
		return client.HasArtifact(ctx, reporter, current.key, sha256)
	}
	upload := func(ctx context.Context, sha256, mediaType string, content []byte) error {
		current, err := d.loadPairedBench(ctx)
		if err != nil {
			return err
		}
		return client.UploadArtifact(ctx, reporter, current.key, sha256, mediaType, content)
	}
	return has, upload, nil
}
