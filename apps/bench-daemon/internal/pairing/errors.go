package pairing

import "errors"

var (
	// ErrDenied means the person refused the code in Dash.
	ErrDenied = errors.New("pairing was denied in Dash")

	// ErrExpired means the code ran out before anyone approved it.
	ErrExpired = errors.New("the pairing code expired before it was approved")

	// ErrInvalidGrant means Dash no longer recognises the code, for instance
	// because the key was already collected.
	ErrInvalidGrant = errors.New("Dash does not recognise the pairing code")

	// ErrUnexpectedAnswer means Dash answered in a way the pairing flow does not define.
	ErrUnexpectedAnswer = errors.New("unexpected answer from Dash")
)
