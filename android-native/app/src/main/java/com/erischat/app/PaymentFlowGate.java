package com.erischat.app;

public final class PaymentFlowGate {

    public static final class Ticket {
        public final String productId;

        private Ticket(String productId) {
            this.productId = productId;
        }
    }

    private Ticket active;
    private boolean launched;
    private String welcomeAccountHash;

    public synchronized Ticket acquire(String productId) {

        if (active != null ||
            !PlayProductPolicy.isKnown(productId))
            return null;

        active = new Ticket(productId);
        launched = false;
        welcomeAccountHash = null;

        return active;
    }

    public synchronized boolean isPreparing(Ticket ticket) {
        return ticket != null &&
            active == ticket && !launched;
    }

    public synchronized boolean markLaunched(Ticket ticket) {

        if (!isPreparing(ticket) ||
            PlayProductPolicy.isWelcome(ticket.productId))
            return false;

        launched = true;

        return true;
    }

    public synchronized boolean markWelcomeLaunched(
        Ticket ticket,
        String accountHash
    ) {

        if (!isPreparing(ticket)
            || !PlayProductPolicy.isWelcome(ticket.productId)
            || !PlayProductPolicy.validAccountHash(accountHash))
            return false;

        welcomeAccountHash = accountHash;
        launched = true;

        return true;
    }

    public synchronized boolean abortPreparing(Ticket ticket) {

        if (!isPreparing(ticket))
            return false;

        active = null;
        launched = false;
        welcomeAccountHash = null;

        return true;
    }

    public synchronized boolean launchRejected(Ticket ticket) {

        if (ticket == null ||
            active != ticket || !launched)
            return false;

        active = null;
        launched = false;
        welcomeAccountHash = null;

        return true;
    }

    public synchronized boolean finishCallback(
        String productId,
        boolean terminalWithoutProduct
    ) {

        if (active == null || !launched ||
            PlayProductPolicy.isWelcome(active.productId))
            return false;

        if (productId == null) {
            if (!terminalWithoutProduct ||
                PlayProductPolicy.isWelcome(active.productId))
                return false;

        } else if (!active.productId.equals(productId)) {
            return false;
        }

        active = null;
        launched = false;
        welcomeAccountHash = null;

        return true;
    }

    public synchronized boolean finishWelcomeCallback(
        String productId,
        String accountHash
    ) {

        if (active == null
            || !launched
            || !PlayProductPolicy.isWelcome(active.productId)
            || !active.productId.equals(productId)
            || !PlayProductPolicy.validAccountHash(accountHash)
            || welcomeAccountHash == null
            || !welcomeAccountHash.equals(accountHash))
            return false;

        active = null;
        launched = false;
        welcomeAccountHash = null;

        return true;
    }

    public synchronized boolean finishWelcomeCancellation(
        String productId
    ) {

        if (active == null || !launched
            || !PlayProductPolicy.isWelcome(active.productId)
            || !active.productId.equals(productId))
            return false;

        active = null;
        launched = false;
        welcomeAccountHash = null;

        return true;
    }

    synchronized String launchedWelcomeProduct() {

        if (active == null || !launched ||
            !PlayProductPolicy.isWelcome(active.productId))
            return null;

        return active.productId;
    }

    public synchronized boolean isBusy() {
        return active != null;
    }
}
