package sandbox

import (
	"context"
	"io"
)

// TestIfAsked runs the test a check has asked for, if one has, as the running
// FolderTests would.
func (b *Builder) TestIfAsked(ctx context.Context, out io.Writer) {
	select {
	case <-b.folderTest().wanted:
		b.testWhenDue(ctx, out)
	default:
	}
}
