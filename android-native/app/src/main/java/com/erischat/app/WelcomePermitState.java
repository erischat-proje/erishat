package com.erischat.app;

final class WelcomePermitState {

    private enum State {
        RESERVED,
        COMMITTING,
        COMMITTED,
        CLAIMED,
        RELEASING,
        RELEASED,
        UNKNOWN
    }

    private State state = State.RESERVED;

    synchronized boolean beginCommit() {

        if (state != State.RESERVED)
            return false;

        state = State.COMMITTING;

        return true;
    }

    synchronized boolean finishCommit(boolean confirmed) {

        if (state != State.COMMITTING)
            return false;

        state = confirmed
            ? State.COMMITTED
            : State.UNKNOWN;

        return confirmed;
    }

    synchronized boolean claim() {

        if (state != State.COMMITTED)
            return false;

        state = State.CLAIMED;

        return true;
    }

    synchronized boolean beginRelease() {

        if (state != State.RESERVED)
            return false;

        state = State.RELEASING;

        return true;
    }

    synchronized boolean finishRelease(boolean confirmed) {

        if (state != State.RELEASING)
            return false;

        state = confirmed
            ? State.RELEASED
            : State.UNKNOWN;

        return confirmed;
    }

    synchronized boolean usable() {

        return state == State.RESERVED
            || state == State.COMMITTED;
    }
}
