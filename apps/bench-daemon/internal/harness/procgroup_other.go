//go:build !unix

package harness

import "os/exec"

// leadGroup does nothing here: this system has no process groups, so a
// cancelled context kills the command only.
func leadGroup(*exec.Cmd) {}

// killGroup does nothing here: this system has no process groups.
func killGroup(*exec.Cmd) {}
