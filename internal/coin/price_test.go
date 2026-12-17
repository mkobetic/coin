package coin

import (
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
)

func Test_PriceParseErrorAndLocation(t *testing.T) {
	assert.Equal(t, (&Price{}).Location(), "")

	// Invalid price line returns error
	_, err := NewParser(strings.NewReader("P not-a-price\n")).Next("bad.prices")
	assert.True(t, err != nil)
}
