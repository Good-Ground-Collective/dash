package tasks_test

import (
	"reflect"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// fakeFor answers a fresh fake that implements the interface type, so the
// test can fill a field of any interface type a Supervisor has.
func fakeFor(t *testing.T, field reflect.StructField) reflect.Value {
	t.Helper()

	fakes := []func() any{
		func() any { return &spyLink{} },
		func() any { return &helperRunner{} },
		func() any { return &failingWorkspaces{} },
		func() any { return &staticEnv{} },
		func() any { return &staticPlugins{} },
		func() any { return &syncBuffer{} },
		func() any { return &fixedSettings{} },
		func() any { return &fakeStacks{} },
	}
	for _, fake := range fakes {
		value := reflect.ValueOf(fake())
		if value.Type().Implements(field.Type) {
			return value
		}
	}
	t.Fatalf("no fake implements the type %s of Supervisor.%s: add one to fakeFor", field.Type, field.Name)
	return reflect.Value{}
}

func fill(t *testing.T, field reflect.StructField, value reflect.Value) {
	t.Helper()

	switch field.Type.Kind() {
	case reflect.Interface:
		value.Set(fakeFor(t, field))
	case reflect.Pointer:
		value.Set(reflect.New(field.Type.Elem()))
	case reflect.Func:
		value.Set(reflect.MakeFunc(field.Type, func([]reflect.Value) []reflect.Value {
			results := make([]reflect.Value, field.Type.NumOut())
			for i := range results {
				results[i] = reflect.Zero(field.Type.Out(i))
			}
			return results
		}))
	case reflect.Int64:
		value.SetInt(7)
	default:
		t.Fatalf("cannot fill Supervisor.%s of type %s: teach fill its kind", field.Name, field.Type)
	}
}

func TestSupervisorCloneCarriesEveryExportedField(t *testing.T) {
	template := &tasks.Supervisor{}
	source := reflect.ValueOf(template).Elem()
	for i := range source.NumField() {
		if field := source.Type().Field(i); field.IsExported() {
			fill(t, field, source.Field(i))
		}
	}

	clone := reflect.ValueOf(template.Clone()).Elem()

	var dropped []string
	for i := range source.NumField() {
		field := source.Type().Field(i)
		if !field.IsExported() {
			continue
		}
		got, want := clone.Field(i), source.Field(i)
		same := got.IsZero() == want.IsZero()
		if field.Type.Kind() != reflect.Func {
			same = got.Equal(want)
		}
		if !same {
			dropped = append(dropped, field.Name)
		}
	}
	if diff := cmp.Diff([]string(nil), dropped); diff != "" {
		t.Errorf("Clone() left these exported fields behind (-want +got):\n%s", diff)
	}
}
