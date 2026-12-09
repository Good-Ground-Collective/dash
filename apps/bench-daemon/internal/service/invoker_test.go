package service_test

import (
	"errors"
	"os/user"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
)

func TestInvokerDefinesTheServiceForTheUserWhoRanSudo(t *testing.T) {
	bench := &user.User{Uid: "501", Gid: "20", Username: "bench", HomeDir: "/Users/bench"}
	root := &user.User{Uid: "0", Gid: "0", Username: "root", HomeDir: "/var/root"}
	lookup := func(id string) (*user.User, error) {
		if id == "501" {
			return bench, nil
		}
		return nil, user.UnknownUserIdError(0)
	}
	tests := []struct {
		name    string
		env     map[string]string
		euid    int
		want    *user.User
		wantErr error
	}{
		{name: "sudo", env: map[string]string{"SUDO_UID": "501", "SUDO_USER": "bench"}, euid: 0, want: bench},
		{name: "not root keeps the current user", env: map[string]string{"SUDO_UID": "501"}, euid: 501, want: root},
		{name: "root without sudo is root", env: nil, euid: 0, want: root},
		{name: "mismatched sudo variables", env: map[string]string{"SUDO_UID": "501", "SUDO_USER": "mallory"}, euid: 0, wantErr: service.ErrSudoUserMismatch},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			invoker := service.Invoker{
				Getenv:   func(key string) string { return test.env[key] },
				EUID:     test.euid,
				LookupID: lookup,
				Current:  func() (*user.User, error) { return root, nil },
			}

			got, err := invoker.Account()

			if !errors.Is(err, test.wantErr) {
				t.Fatalf("Account() error = %v, want %v", err, test.wantErr)
			}
			if got != test.want {
				t.Errorf("Account() = %+v, want %+v", got, test.want)
			}
		})
	}
}
