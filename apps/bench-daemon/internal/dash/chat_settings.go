package dash

import "encoding/json"

// ChatSettings is what is said of a chat's model and effort. A setting that is
// not named leaves the chat's as it is.
type ChatSettings struct {
	Model  SettingChange `json:"model,omitzero"`
	Effort SettingChange `json:"effort,omitzero"`
}

// SettingChange is what is said of one setting. Its zero value does not name
// the setting, which JSON says by leaving the field out. A named setting with no
// value, null in JSON, goes back to the default.
type SettingChange struct {
	Named bool
	Value *string
}

// ToDefault is the change that puts a setting back to its default.
func ToDefault() SettingChange { return SettingChange{Named: true} }

// IsZero says whether the setting is not named, so that JSON leaves it out.
func (c SettingChange) IsZero() bool { return !c.Named }

// MarshalJSON writes the value, or null for the default.
func (c SettingChange) MarshalJSON() ([]byte, error) { return json.Marshal(c.Value) }

// UnmarshalJSON reads a value or null, either of which names the setting.
func (c *SettingChange) UnmarshalJSON(data []byte) error {
	c.Named = true
	return json.Unmarshal(data, &c.Value)
}
