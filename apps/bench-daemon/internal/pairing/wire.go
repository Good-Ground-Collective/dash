// Package pairing is the bench's side of pairing with Dash: it asks Mission
// Control for a device code, waits while a person approves it in Dash, and
// collects the key scoped to that bench.
package pairing

import (
	"fmt"
	"strings"
	"time"
)

const (
	benchDaemonClientID = "dash-bench-daemon"
	deviceGrantType     = "urn:ietf:params:oauth:grant-type:device_code"
	defaultInterval     = 5 * time.Second
	slowDownStep        = 5 * time.Second
)

// DeviceCode is what Dash answers a request to pair with: the code a person
// enters in Dash, and the secret the bench polls with.
type DeviceCode struct {
	DeviceCode              string `json:"device_code"`
	UserCode                string `json:"user_code"`
	VerificationURI         string `json:"verification_uri"`
	VerificationURIComplete string `json:"verification_uri_complete"`
	ExpiresIn               int    `json:"expires_in"`
	Interval                int    `json:"interval"`
}

// DisplayCode is the code the way people read it aloud, such as KXQF-7HPM.
func (d DeviceCode) DisplayCode() string {
	code := strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(d.UserCode))
	if len(code) != 8 {
		return code
	}
	return code[:4] + "-" + code[4:]
}

// Link is the address to open to approve this code: the complete one with the
// code in it when Dash sent one, otherwise the plain one, where the code is typed.
func (d DeviceCode) Link() string {
	if d.VerificationURIComplete != "" {
		return d.VerificationURIComplete
	}
	return d.VerificationURI
}

// Paired is the bench account Dash created or reset for this bench, and the
// key the bench keeps from then on.
type Paired struct {
	APIKey  string   `json:"apiKey"`
	BenchID string   `json:"benchId"`
	Scopes  []string `json:"scopes"`
	Rotated bool     `json:"rotated"`
}

// String names the bench and never includes the key, so printing a Paired
// cannot leak it.
func (p Paired) String() string {
	return fmt.Sprintf("bench %q", p.BenchID)
}

type codeRequest struct {
	ClientID string `json:"client_id"`
}

type keyRequest struct {
	GrantType  string `json:"grant_type"`
	DeviceCode string `json:"device_code"`
	ClientID   string `json:"client_id"`
}

type refusal struct {
	Error       string `json:"error"`
	Description string `json:"error_description"`
}
