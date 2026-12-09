package keychain

import (
	"context"
	"errors"
	"testing"

	"github.com/zalando/go-keyring"
)

// TestProbeWritesThenDeletesTheTestItem, like every test in this file, swaps
// go-keyring's package-level provider for an in-process mock, so none of them
// may call t.Parallel.
func TestProbeWritesThenDeletesTheTestItem(t *testing.T) {
	keyring.MockInit()
	k := Keychain{goos: "linux"}

	if err := k.SaveProbe(t.Context()); err != nil {
		t.Fatalf("SaveProbe() = %v, want nil", err)
	}
	if _, err := keyring.Get(Service, probeAccount); err != nil {
		t.Fatalf("probe item after SaveProbe: Get = %v, want it present", err)
	}
	if err := k.DeleteProbe(t.Context()); err != nil {
		t.Fatalf("DeleteProbe() = %v, want nil", err)
	}
	if _, err := keyring.Get(Service, probeAccount); !errors.Is(err, keyring.ErrNotFound) {
		t.Errorf("Get after DeleteProbe = %v, want keyring.ErrNotFound", err)
	}
}

func TestDeleteProbeWithNoItemSucceeds(t *testing.T) {
	keyring.MockInit()

	if err := (Keychain{goos: "linux"}).DeleteProbe(t.Context()); err != nil {
		t.Errorf("DeleteProbe() with no item = %v, want nil", err)
	}
}

func TestProbeFailuresAreUnavailableErrorsWrappingTheCause(t *testing.T) {
	injected := errors.New("keychain is locked")
	keyring.MockInitWithError(injected)
	k := Keychain{goos: "linux"}

	for name, op := range map[string]func(context.Context) error{
		"SaveProbe":   k.SaveProbe,
		"DeleteProbe": k.DeleteProbe,
	} {
		err := op(t.Context())
		var unavailable *UnavailableError
		if !errors.As(err, &unavailable) {
			t.Errorf("%s() = %v, want an *UnavailableError", name, err)
		}
		if !errors.Is(err, injected) {
			t.Errorf("%s() = %v, want it to wrap the injected error", name, err)
		}
	}
}
