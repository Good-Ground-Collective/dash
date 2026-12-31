package sampling

import (
	"context"
	"reflect"
	"time"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// runInfo describes the bench to Dash when it starts and again whenever the
// description changes, checking every InfoCheck.
func (s *Sampler) runInfo(ctx context.Context) {
	var told standards.BenchInfoV1Payload
	hasTold := false

	for {
		info, err := s.host.Info(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			s.noteFailure("bench descriptions", err)
		} else if hasTold && reflect.DeepEqual(info, told) {
			s.noteSuccess("bench descriptions")
		} else {
			sent := s.deliver(ctx, "bench descriptions", func(ctx context.Context) error {
				return s.dash.ReportInfo(ctx, s.infoMessage(info))
			})
			if !sent {
				return
			}
			told, hasTold = info, true
		}

		if !s.awaitNextDescription(ctx) {
			return
		}
	}
}

// awaitNextDescription waits for the next check of the bench's description, or
// for word that the bench changed, and reports false when ctx ends first.
func (s *Sampler) awaitNextDescription(ctx context.Context) bool {
	timer := time.NewTimer(s.timing.InfoCheck)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return false
	case <-s.benchChanged:
	case <-timer.C:
	}
	return true
}

// runSampling takes a metrics sample every interval and puts it in the
// backlog. It never talks to Dash, so a Dash that is slow or down cannot make
// it miss a sample.
func (s *Sampler) runSampling(ctx context.Context) {
	for {
		sample, err := s.meter.Measure(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			s.noteFailure("metrics samples", err)
		} else {
			s.noteSuccess("metrics samples")
			if err := s.backlog.Add(sample); err != nil {
				s.noteFailure("metrics backlog writes", err)
			} else {
				s.noteSuccess("metrics backlog writes")
			}
			s.wakeDelivery()
		}

		if !sleep(ctx, s.sampleInterval()) {
			return
		}
	}
}

func (s *Sampler) wakeDelivery() {
	select {
	case s.wakeSend <- struct{}{}:
	default:
	}
}

// runDelivery sends the backlog to Dash oldest first, one sample per message,
// and removes each sample once Dash has answered for it. After an outage it
// sends everything the outage left, in order, and carries on with new samples.
func (s *Sampler) runDelivery(ctx context.Context) {
	for {
		if !s.deliverBacklog(ctx) {
			return
		}

		select {
		case <-ctx.Done():
			return
		case <-s.wakeSend:
		}
	}
}

func (s *Sampler) deliverBacklog(ctx context.Context) bool {
	for {
		sample, waiting := s.backlog.Oldest()
		if !waiting {
			return true
		}

		sent := s.deliver(ctx, "metrics", func(ctx context.Context) error {
			_, err := s.dash.ReportMetrics(ctx, s.metricsMessage(sample))
			return err
		})
		if !sent {
			return false
		}

		if err := s.backlog.Acknowledge(sample.SampledAt); err != nil {
			s.noteFailure("metrics backlog writes", err)
		} else {
			s.noteSuccess("metrics backlog writes")
		}
	}
}

// runProcesses reports the watch list's processes every interval. A report
// that fails is not kept: the next one is fresher.
func (s *Sampler) runProcesses(ctx context.Context) {
	for {
		err := s.reportProcesses(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			s.noteFailure("process reports", err)
		} else {
			s.noteSuccess("process reports")
		}

		if !sleep(ctx, s.sampleInterval()) {
			return
		}
	}
}

func (s *Sampler) reportProcesses(ctx context.Context) error {
	report, err := s.watcher.Watch(ctx, s.watchList())
	if err != nil {
		return err
	}
	return s.dash.ReportProcesses(ctx, s.processesMessage(report))
}

// runHarnesses reports the harnesses found when it starts, every HarnessRecheck
// after that, and straight away when Recheck is called.
func (s *Sampler) runHarnesses(ctx context.Context) {
	for {
		found, err := s.finder.Find(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			s.noteFailure("harness lists", err)
		} else if !s.deliver(ctx, "harness lists", func(ctx context.Context) error {
			return s.dash.ReportHarnesses(ctx, s.harnessesMessage(found))
		}) {
			return
		}

		timer := time.NewTimer(s.timing.HarnessRecheck)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-s.recheck:
			timer.Stop()
		case <-timer.C:
		}
	}
}
