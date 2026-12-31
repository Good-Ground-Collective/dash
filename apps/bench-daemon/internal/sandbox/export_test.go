package sandbox

import "context"

// TestIfAsked runs the test a check has asked for, if one has, as the running
// FolderTests would.
func (b *Builder) TestIfAsked(ctx context.Context) {
	select {
	case <-b.folderTest().wanted:
		b.testWhenDue(ctx)
	default:
	}
}
