package random

import (
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestToken(t *testing.T) {
	tok := Token()
	if !strings.HasPrefix(tok, "gwd-") {
		t.Fatalf("expected token to start with %q, got %q", "gwd-", tok)
	}
	if strings.Contains(tok, "openlist") {
		t.Fatalf("expected token not to contain %q, got %q", "openlist", tok)
	}

	rest := strings.TrimPrefix(tok, "gwd-")
	const (
		uuidLen = 36
		randLen = 64
	)
	if len(rest) != uuidLen+randLen {
		t.Fatalf("expected token body length %d, got %d (%q)", uuidLen+randLen, len(rest), rest)
	}

	uuidPart := rest[:uuidLen]
	if _, err := uuid.Parse(uuidPart); err != nil {
		t.Fatalf("expected valid UUID prefix %q: %v", uuidPart, err)
	}

	randPart := rest[uuidLen:]
	for i := 0; i < len(randPart); i++ {
		if !strings.ContainsRune(letterBytes, rune(randPart[i])) {
			t.Fatalf("unexpected character %q at index %d in random suffix %q", randPart[i], i, randPart)
		}
	}

	tok2 := Token()
	if tok == tok2 {
		t.Fatalf("expected consecutive tokens to differ, both were %q", tok)
	}
}
