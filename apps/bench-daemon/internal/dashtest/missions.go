package dashtest

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"sync"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// missionStore is what the fake Dash holds of the mission.status messages sent to it.
type missionStore struct {
	mu        sync.Mutex
	forced    int
	reporters []string
	reports   []standards.MissionStatusV1
	requests  int
}

// ForceMissionStatus makes the missions route answer every request with status
// and keep nothing, as Mission Control does when it is down or refuses a key. A
// status of zero turns it off.
func (s *Server) ForceMissionStatus(status int) {
	s.missions.mu.Lock()
	defer s.missions.mu.Unlock()
	s.missions.forced = status
}

// MissionReports are the mission.status messages stored, oldest first.
func (s *Server) MissionReports() []standards.MissionStatusV1 {
	s.missions.mu.Lock()
	defer s.missions.mu.Unlock()
	return slices.Clone(s.missions.reports)
}

// MissionReporters are the reporter names the stored mission reports were sent under.
func (s *Server) MissionReporters() []string {
	s.missions.mu.Lock()
	defer s.missions.mu.Unlock()
	return slices.Clone(s.missions.reporters)
}

// MissionRequests counts every request the missions route received, stored or not.
func (s *Server) MissionRequests() int {
	s.missions.mu.Lock()
	defer s.missions.mu.Unlock()
	return s.missions.requests
}

func (s *Server) handleMission(w http.ResponseWriter, r *http.Request) {
	s.missions.mu.Lock()
	defer s.missions.mu.Unlock()
	s.missions.requests++

	key, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || (key != s.options.APIKey && !slices.Contains(s.options.OtherAPIKeys, key)) {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if s.missions.forced != 0 {
		w.WriteHeader(s.missions.forced)
		return
	}

	var report standards.MissionStatusV1
	if err := json.NewDecoder(r.Body).Decode(&report); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.missions.reporters = append(s.missions.reporters, r.PathValue("reporterName"))
	s.missions.reports = append(s.missions.reports, report)
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write([]byte(`{"outcome":"stored"}`))
}
