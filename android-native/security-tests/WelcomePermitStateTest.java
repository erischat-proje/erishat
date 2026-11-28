package com.erischat.app;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;

public class WelcomePermitStateTest {

    private static int passed = 0;

    private static void check(
        boolean result, String name
    ) {

        if (!result)
            throw new AssertionError(name);

        passed++;

        System.out.println("PASS: " + name);
    }

    public static void main(String[] args)
        throws Exception {

        WelcomePermitState state =
            new WelcomePermitState();

        check(state.usable(),
            "Initial reservation usable");

        check(!state.claim(),
            "Reservation cannot launch");

        check(state.beginCommit(),
            "Commit begins once");

        check(!state.beginCommit(),
            "Duplicate commit blocked");

        check(!state.beginRelease(),
            "Commit in flight cannot release");

        check(!state.claim(),
            "Unconfirmed commit cannot launch");

        check(state.finishCommit(true),
            "Server commitment accepted");

        check(!state.beginRelease(),
            "Committed permit cannot release");

        check(state.claim(),
            "Committed permit can launch");

        check(!state.claim(),
            "Repeated launch blocked");

        WelcomePermitState released =
            new WelcomePermitState();

        check(released.beginRelease(),
            "Unused reservation release");

        check(!released.beginCommit(),
            "Release in flight cannot commit");

        check(released.finishRelease(true),
            "Release confirmed");

        check(!released.claim(),
            "Released permit cannot launch");

        WelcomePermitState unknown =
            new WelcomePermitState();

        unknown.beginCommit();

        check(!unknown.finishCommit(false),
            "Network failure is not success");

        check(!unknown.beginRelease(),
            "Unknown commit remains locked");

        check(!unknown.beginCommit(),
            "Unknown commit cannot retry");

        check(!unknown.claim(),
            "Unknown commitment cannot launch");

        WelcomePermitState race =
            new WelcomePermitState();

        CountDownLatch start =
            new CountDownLatch(1);

        AtomicInteger winners =
            new AtomicInteger();

        Thread commit = new Thread(() -> {

            try {
                start.await();

                if (race.beginCommit())
                    winners.incrementAndGet();

            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
            }
        });

        Thread release = new Thread(() -> {

            try {
                start.await();

                if (race.beginRelease())
                    winners.incrementAndGet();

            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
            }
        });

        commit.start();
        release.start();

        start.countDown();

        commit.join(5000);
        release.join(5000);

        check(!commit.isAlive() && !release.isAlive(),
            "Concurrent operations completed");

        check(winners.get() == 1,
            "Commit release race has one winner");

        if (passed != 20)
            throw new AssertionError("Wrong test count");

        System.out.println(
            "=== WELCOME PERMIT STATE: 20/20 PASS ==="
        );
    }
}
