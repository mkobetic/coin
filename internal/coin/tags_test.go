package coin

import (
	"fmt"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
)

func Test_ParseTags(t *testing.T) {
	for i, test := range []struct {
		line string
		tags string
	}{
		{
			line: "hello #foo hi",
			tags: `map[foo:]`,
		},
		{
			line: "hello #foo:   hi ho   ",
			tags: `map[foo:hi ho]`,
		},
		{
			line: "#foo: hi, #bar there #baz: and now what",
			tags: `map[bar: baz:and now what foo:hi]`,
		},
		{
			line: "hello #foo: hi, #bar: there, #baz: now",
			tags: `map[bar:there baz:now foo:hi]`,
		},
	} {
		t.Run(fmt.Sprintf("%d %s", i, test.line), func(t *testing.T) {
			tags := ParseTags(test.line)
			out := fmt.Sprintf("%v", tags)
			assert.Equal(t, test.tags, out)
		})
	}
}

func Test_TagsMethodsAndMatcher(t *testing.T) {
	// Nil Tags behavior
	var nilTags Tags
	assert.False(t, nilTags.Includes("foo"))
	assert.Equal(t, nilTags.Value("foo"), "")
	assert.Equal(t, len(nilTags.Keys()), 0)
	assert.Equal(t, len(nilTags.KeysAndValues()), 0)

	// ParseTags with no tags returns nil
	assert.True(t, ParseTags("just a plain note") == nil)

	// Includes, Value, Keys, KeysAndValues, With
	t1 := ParseTags("#b: two, #a")
	assert.True(t, t1.Includes("a"))
	assert.True(t, t1.Includes("b"))
	assert.False(t, t1.Includes("c"))
	assert.Equal(t, t1.Value("a"), "")
	assert.Equal(t, t1.Value("b"), "two")
	assert.EqualStrings(t, t1.Keys(), "a", "b")
	assert.EqualStrings(t, t1.KeysAndValues(), "a", "b:two")

	t2 := ParseTags("#b: override, #c: three")
	merged := t1.With(t2)
	assert.EqualStrings(t, merged.KeysAndValues(), "a", "b:override", "c:three")
	// Original maps unchanged
	assert.Equal(t, t1.Value("b"), "two")

	// NewTagMatcher & Match
	assert.True(t, NewTagMatcher("") == nil)

	mKey := NewTagMatcher("foo")
	assert.False(t, mKey.Match(nilTags))
	assert.True(t, mKey.Match(ParseTags("#FOO: bar")))
	assert.False(t, mKey.Match(ParseTags("#other: bar")))

	mKeyVal := NewTagMatcher("cat:food")
	assert.True(t, mKeyVal.Match(ParseTags("#cat: seafood")))
	assert.False(t, mKeyVal.Match(ParseTags("#cat: rent")))

	mInv := NewTagMatcher("!cat:rent")
	assert.False(t, mInv.Match(nilTags))
	assert.True(t, mInv.Match(ParseTags("#cat: food")))
	assert.False(t, mInv.Match(ParseTags("#cat: rent")))
}
