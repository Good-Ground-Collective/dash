package selfupdate

import (
	"cmp"
	"strconv"
	"strings"
)

// Version is a release version of the form major.minor.patch.
type Version [3]int

// ParseVersion reads a plain x.y.z version, with or without a leading v. A
// development build's `dev`, and anything with a pre-release or build suffix,
// is not a Version, so only a stamped release can update itself.
func ParseVersion(text string) (Version, bool) {
	parts := strings.Split(strings.TrimPrefix(text, "v"), ".")
	if len(parts) != len(Version{}) {
		return Version{}, false
	}

	var version Version
	for i, part := range parts {
		number, err := strconv.Atoi(part)
		if err != nil || number < 0 || strconv.Itoa(number) != part {
			return Version{}, false
		}
		version[i] = number
	}
	return version, true
}

// Compare orders versions: negative when v is older than other, zero when
// they are the same and positive when v is newer.
func (v Version) Compare(other Version) int {
	for i := range v {
		if order := cmp.Compare(v[i], other[i]); order != 0 {
			return order
		}
	}
	return 0
}

// String is the version without a leading v.
func (v Version) String() string {
	return strconv.Itoa(v[0]) + "." + strconv.Itoa(v[1]) + "." + strconv.Itoa(v[2])
}
