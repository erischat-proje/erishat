import com.erischat.app.PaymentFlowGate;

public class PaymentFlowGateTest {

    private static int passed = 0;

    private static void check(boolean result, String name) {

        if (!result)
            throw new AssertionError(name);

        passed++;
        System.out.println("PASS: " + name);
    }

    public static void main(String[] args) {

        PaymentFlowGate gate = new PaymentFlowGate();

        check(!gate.isBusy(), "Initially available");

        check(gate.acquire("fake_product") == null,
            "Unknown product rejected");

        PaymentFlowGate.Ticket standard =
            gate.acquire("lidya_001");

        check(standard != null,
            "Standard checkout acquired");

        check(gate.acquire("welcome_gold_v1") == null,
            "Welcome blocked during standard checkout");

        check(gate.acquire("lidya_002") == null,
            "Concurrent standard checkout blocked");

        check(!gate.finishCallback("lidya_001", false),
            "Callback cannot unlock preparation");

        check(gate.abortPreparing(standard),
            "Preparation cancellation");

        PaymentFlowGate.Ticket welcome =
            gate.acquire("welcome_gold_v1");

        check(welcome != null,
            "Welcome checkout acquired");

        check(gate.acquire("lidya_001") == null,
            "Standard blocked during welcome checkout");

        check(!gate.markLaunched(standard),
            "Old ticket cannot launch");

        String ownerHash = "a".repeat(64);
        String otherHash = "b".repeat(64);

        check(gate.markWelcomeLaunched(
            welcome, ownerHash
        ),
            "Current ticket launches once");

        check(!gate.markLaunched(welcome),
            "Repeated launch blocked");

        check(!gate.abortPreparing(welcome),
            "Launched payment cannot timeout");

        check(!gate.finishCallback("lidya_001", false),
            "Unrelated product callback rejected");

        check(gate.finishWelcomeCallback(
            "welcome_gold_v1", ownerHash
        ), "Matching callback releases lock");

        check(!gate.isBusy(),
            "Payment gate available again");


        PaymentFlowGate secure =
            new PaymentFlowGate();

        PaymentFlowGate.Ticket ticket =
            secure.acquire("welcome_silver_v1");

        check(ticket != null,
            "Welcome account-bound ticket");

        check(!secure.markLaunched(ticket),
            "Unbound welcome launch rejected");

        check(!secure.markWelcomeLaunched(ticket, null),
            "Missing account hash rejected");

        check(!secure.markWelcomeLaunched(ticket, ""),
            "Empty account hash rejected");

        check(!secure.markWelcomeLaunched(ticket, "abc"),
            "Short account hash rejected");

        check(!secure.markWelcomeLaunched(
            ticket, "A".repeat(64)
        ), "Invalid account hash rejected");

        check(!secure.finishWelcomeCallback(
            "welcome_silver_v1", ownerHash
        ), "Callback during preparation rejected");

        check(secure.markWelcomeLaunched(
            ticket, ownerHash
        ), "Valid account-bound launch");

        check(!secure.markWelcomeLaunched(
            ticket, ownerHash
        ), "Duplicate welcome launch rejected");

        check(!secure.finishCallback(null, true),
            "Uncorrelated cancellation rejected");

        check(!secure.finishCallback(
            "welcome_silver_v1", false
        ), "Legacy welcome callback rejected");

        check(!secure.finishWelcomeCallback(
            "welcome_silver_v1", otherHash
        ), "Foreign account callback rejected");

        check(!secure.finishWelcomeCallback(
            "welcome_gold_v1", ownerHash
        ), "Different product callback rejected");

        check(!secure.finishWelcomeCallback(
            "welcome_silver_v1", null
        ), "Missing callback account rejected");

        check(!secure.finishWelcomeCallback(
            "welcome_silver_v1", ""
        ), "Empty callback account rejected");

        check(secure.isBusy(),
            "Lock retained after invalid callbacks");

        check(secure.acquire("lidya_001") == null,
            "Second payment remains blocked");

        check(secure.finishWelcomeCallback(
            "welcome_silver_v1", ownerHash
        ), "Matching account callback accepted");

        check(!secure.finishWelcomeCallback(
            "welcome_silver_v1", ownerHash
        ), "Duplicate completion rejected");

        PaymentFlowGate.Ticket next =
            secure.acquire("welcome_silver_v1");

        check(next != null &&
            secure.markWelcomeLaunched(next, otherHash),
            "New account payment binding");

        check(!secure.finishWelcomeCallback(
            "welcome_silver_v1", ownerHash
        ), "Previous account callback rejected");

        check(secure.finishWelcomeCallback(
            "welcome_silver_v1", otherHash
        ), "New account callback accepted");

        PaymentFlowGate.Ticket legacy =
            secure.acquire("lidya_001");

        check(legacy != null &&
            secure.markLaunched(legacy),
            "Standard payment remains compatible");

        check(secure.finishCallback(null, true)
            && !secure.isBusy(),
            "Standard cancellation remains compatible");

        PaymentFlowGate cancelled =
            new PaymentFlowGate();

        PaymentFlowGate.Ticket pending =
            cancelled.acquire("welcome_gold_v1");

        check(!cancelled.finishWelcomeCancellation(
            "welcome_gold_v1"
        ), "V2310 cancellation during preparation");

        check(cancelled.markWelcomeLaunched(
            pending, ownerHash
        ), "V2310 welcome launch");

        check(!cancelled.finishWelcomeCancellation(
            "welcome_silver_v1"
        ), "V2310 unrelated cancellation rejected");

        check(cancelled.finishWelcomeCancellation(
            "welcome_gold_v1"
        ), "V2310 terminal cancellation releases local gate");

        check(!cancelled.isBusy(),
            "V2310 payment gate available again");

        check(!cancelled.finishWelcomeCancellation(
            "welcome_gold_v1"
        ), "V2310 repeated cancellation ignored");

        check(cancelled.acquire("lidya_001") != null,
            "V2310 other payment can proceed");

        if (passed != 47)
            throw new AssertionError("Test count mismatch");

        System.out.println(
            "=== PAYMENT FLOW GATE: 47/47 PASS ==="
        );
    }
}
