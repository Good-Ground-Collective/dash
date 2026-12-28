package sandbox

import standards "github.com/Good-Ground-Collective/dash/packages/standards/go"

// The catalog's images, pinned by the digest of their multi-platform index.
const (
	postgresImage = "postgres:18-alpine@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5"
	redisImage    = "redis:8-alpine@sha256:7c001f908c1ff6b7cb87fabf75dce17abea4de0f4a4a1e26d94a43a7c2a4ddb2"
)

// Catalog are the services Dash lets any boxed task add, whatever its stack
// file says. Each call answers its own copy.
//
// Their passwords are not secrets: a service can be reached only from the
// task's own network. Postgres is asked over TCP, since on its first start the
// image runs a temporary server that listens on its unix socket alone. Redis is
// asked with -e, without which redis-cli exits 0 on an error reply, such as that
// of a server still loading.
func Catalog() []standards.StackService {
	return []standards.StackService{
		{
			Name:  "postgres",
			Image: postgresImage,
			Port:  5432,
			Env:   map[string]string{"POSTGRES_PASSWORD": "dash"},
			HealthCheck: &standards.StackHealthCheck{
				Command:            []string{"pg_isready", "-h", "127.0.0.1", "-U", "postgres"},
				IntervalSeconds:    1,
				StartPeriodSeconds: 60,
			},
		},
		{
			Name:  "redis",
			Image: redisImage,
			Port:  6379,
			HealthCheck: &standards.StackHealthCheck{
				Command:         []string{"redis-cli", "-e", "ping"},
				IntervalSeconds: 1,
			},
		},
	}
}
