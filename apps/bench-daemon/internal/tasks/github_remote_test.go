package tasks_test

import (
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

func TestGitHubRepository(t *testing.T) {
	cases := []struct {
		remote   string
		want     string
		wantOkay bool
	}{
		{remote: "https://github.com/owner/repo", want: "owner/repo", wantOkay: true},
		{remote: "https://github.com/owner/repo.git", want: "owner/repo", wantOkay: true},
		{remote: "https://github.com/owner/repo.git\n", want: "owner/repo", wantOkay: true},
		{remote: "https://token@github.com/owner/repo.git", want: "owner/repo", wantOkay: true},
		{remote: "git@github.com:owner/repo.git", want: "owner/repo", wantOkay: true},
		{remote: "git@github.com:owner/repo", want: "owner/repo", wantOkay: true},
		{remote: "ssh://git@github.com/owner/repo.git", want: "owner/repo", wantOkay: true},
		{remote: "https://github.com/owner/repo.name.git", want: "owner/repo.name", wantOkay: true},
		{remote: "https://gitlab.com/owner/repo.git"},
		{remote: "https://github.com/owner"},
		{remote: "/srv/git/repo.git"},
		{remote: ""},
	}
	for _, tc := range cases {
		t.Run(tc.remote, func(t *testing.T) {
			got, okay := tasks.GitHubRepository(tc.remote)

			if got != tc.want || okay != tc.wantOkay {
				t.Errorf("GitHubRepository(%q) = %q, %v, want %q, %v", tc.remote, got, okay, tc.want, tc.wantOkay)
			}
		})
	}
}
