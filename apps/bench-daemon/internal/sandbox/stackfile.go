package sandbox

import (
	"errors"
	"io/fs"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// readStackFile answers the repository's stack file, or an empty one when it
// has none or the task has no repository, whose folder an agent writes.
func readStackFile(request Request) (standards.StackFile, error) {
	if request.Repository == "" {
		return standards.StackFile{}, nil
	}
	folder, err := openClone(request.Dir)
	if err != nil {
		return standards.StackFile{}, err
	}
	defer folder.close()

	content, err := folder.read(standards.StackFilePath, standards.StackFileMaxBytes)
	if errors.Is(err, fs.ErrNotExist) {
		return standards.StackFile{}, nil
	}
	if err != nil {
		return standards.StackFile{}, &Error{Code: CodeStackFileInvalid, Message: standards.StackFilePath + " cannot be read: " + err.Error(), cause: err}
	}

	file, err := standards.ReadStackFile(content)
	if err != nil {
		return standards.StackFile{}, &Error{Code: CodeStackFileInvalid, Message: err.Error(), cause: err}
	}
	return file, nil
}
