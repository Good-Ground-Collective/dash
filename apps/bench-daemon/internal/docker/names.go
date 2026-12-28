package docker

import (
	"encoding/json"
	"net/url"
	"regexp"
	"strings"
)

const maxNameLength = 255

var (
	objectName     = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]*$`)
	imageReference = regexp.MustCompile(`^(?:[a-zA-Z0-9]+(?:[.-]+[a-zA-Z0-9]+)*(?::[0-9]+)?/)?` +
		`[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*(?:/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)*` +
		`(?::\w[\w.-]{0,127})?(?:@[a-z0-9]+:[a-fA-F0-9]{32,})?$`)
	imageID     = regexp.MustCompile(`^sha256:[a-f0-9]{64}$`)
	containerID = regexp.MustCompile(`^[a-f0-9]{64}$`)
)

// objectPath is the path of the container, network or volume name under
// collection, refusing a name that would address something else.
func objectPath(op, collection, name, action string) (string, error) {
	if err := checkName(op, name); err != nil {
		return "", err
	}
	return "/" + collection + "/" + name + action, nil
}

func checkName(op, name string) error {
	if len(name) > maxNameLength || !objectName.MatchString(name) {
		return &Error{Op: op, Message: "the name or ID is not valid", causes: []error{ErrInvalidName}}
	}
	return nil
}

func checkImage(op, ref string) error {
	if len(ref) > maxNameLength*2 || !imageReference.MatchString(ref) {
		return &Error{Op: op, Message: "the image reference is not valid", causes: []error{ErrInvalidName}}
	}
	return nil
}

// repositoryAndTag splits a reference into what the engine pulls and the tag or
// digest of it. A reference with neither is refused, since pulling one fetches
// every tag. A colon before the last slash is a registry's port, not a tag.
func repositoryAndTag(op, ref string) (repository, tag string, err error) {
	if err := checkImage(op, ref); err != nil {
		return "", "", err
	}
	repository, digest, _ := strings.Cut(ref, "@")
	if colon := strings.LastIndex(repository, ":"); colon > strings.LastIndex(repository, "/") {
		repository, tag = repository[:colon], repository[colon+1:]
	}
	if digest != "" {
		tag = digest
	}
	if tag == "" || imageID.MatchString(ref) {
		return "", "", &Error{Op: op, Message: "the image reference needs a tag or a digest", causes: []error{ErrInvalidName}}
	}
	return repository, tag, nil
}

// labelQuery is the query that limits a list or a prune to the objects carrying
// every one of labels. It refuses no labels, and a blank key or value, which
// would match objects that are not the caller's.
func labelQuery(op string, labels map[string]string, more map[string]string) (url.Values, error) {
	refused := &Error{Op: op, Message: "a label filter with a key and a value is needed", causes: []error{ErrNoLabels}}
	if len(labels) == 0 {
		return nil, refused
	}
	wanted := map[string]bool{}
	for key, value := range labels {
		if strings.TrimSpace(key) == "" || strings.TrimSpace(value) == "" || strings.Contains(key, "=") {
			return nil, refused
		}
		wanted[key+"="+value] = true
	}
	filters := map[string]map[string]bool{"label": wanted}
	for name, value := range more {
		filters[name] = map[string]bool{value: true}
	}
	return filterQuery(op, filters)
}

func filterQuery(op string, filters map[string]map[string]bool) (url.Values, error) {
	encoded, err := json.Marshal(filters)
	if err != nil {
		return nil, &Error{Op: op, Message: "the filter could not be written"}
	}
	return url.Values{"filters": {string(encoded)}}, nil
}
