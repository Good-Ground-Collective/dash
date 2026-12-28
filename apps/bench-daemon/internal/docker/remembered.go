package docker

import "slices"

// rememberedEnv is the environment values of one container. Every call about
// any container masks all that are remembered, since an engine can be asked
// about a container by name, ID or part of an ID. They are dropped only when
// their own container is removed by its name or full ID.
type rememberedEnv struct {
	name   string
	id     string
	values []string
}

// rememberEnv holds values from before the container is asked for, so that one
// created by a call that then failed on the way back is still covered.
func (c *Client) rememberEnv(name string, values []string) *rememberedEnv {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry := &rememberedEnv{name: name, values: values}
	c.remembered = append(c.remembered, entry)
	return entry
}

func (c *Client) identifyEnv(entry *rememberedEnv, id string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry.id = id
}

func (c *Client) forgetEnv(gone func(*rememberedEnv) bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.remembered = slices.DeleteFunc(c.remembered, gone)
}

func (c *Client) rememberedValues() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	var values []string
	for _, entry := range c.remembered {
		values = append(values, entry.values...)
	}
	return values
}
