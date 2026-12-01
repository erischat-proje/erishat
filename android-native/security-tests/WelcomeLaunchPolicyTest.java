import com.erischat.app.WelcomeLaunchPolicy;

public class WelcomeLaunchPolicyTest {

    static int passed = 0;

    static void check(boolean result, String name) {

        if (!result)
            throw new AssertionError(name);

        passed++;

        System.out.println("PASS: " + name);
    }

    public static void main(String[] args) {

        String request = "a".repeat(32);
        String hash = "b".repeat(64);

        String uuid =
            "12345678-1234-1234-1234-123456789012";

        String product = "welcome_gold_v1";
        check(WelcomeLaunchPolicy.validPurchaseOption(product,"gold-buy-v1"), "Gold alias");
        check(WelcomeLaunchPolicy.validPurchaseOption("welcome_bronze_v1","bronze-buy-v1"), "Bronze alias");
        check(WelcomeLaunchPolicy.validPurchaseOption("welcome_silver_v1","silver-buy-v1"), "Silver alias");
        check(WelcomeLaunchPolicy.validPurchaseOption(product,"standart"), "Original option");
        check(!WelcomeLaunchPolicy.validPurchaseOption(product,"silver-buy-v1"), "Wrong tier option rejected");
        check(!WelcomeLaunchPolicy.validPurchaseOption("lidya_001","gold-buy-v1"), "Normal product alias rejected");

        check(WelcomeLaunchPolicy.validRequest(request),
            "Valid request");

        check(!WelcomeLaunchPolicy.validRequest("short"),
            "Invalid request rejected");

        check(!WelcomeLaunchPolicy.validRequest(null),
            "Missing request rejected");

        check(WelcomeLaunchPolicy.validUuid(uuid),
            "Canonical UUID");

        check(!WelcomeLaunchPolicy.validUuid("1-1-1-1-1"),
            "Noncanonical UUID rejected");

        check(WelcomeLaunchPolicy.validBinding(
            product,request,product,"gold",
            request,hash,uuid,uuid
        ), "Valid launch binding");

        check(!WelcomeLaunchPolicy.validBinding(
            product,request,"lidya_001","gold",
            request,hash,uuid,uuid
        ), "Wrong product rejected");

        check(!WelcomeLaunchPolicy.validBinding(
            product,request,product,"silver",
            request,hash,uuid,uuid
        ), "Wrong tier rejected");

        check(!WelcomeLaunchPolicy.validBinding(
            product,request,product,"gold",
            "c".repeat(32),hash,uuid,uuid
        ), "Wrong request rejected");

        check(!WelcomeLaunchPolicy.validBinding(
            product,request,product,"gold",
            request,"invalid",uuid,uuid
        ), "Invalid account binding rejected");

        check(WelcomeLaunchPolicy.validWindow(
            1000,91000
        ), "Valid 90-second permit");

        check(!WelcomeLaunchPolicy.validWindow(
            1000,1000
        ), "Expired permit rejected");

        check(!WelcomeLaunchPolicy.validWindow(
            1000,91001
        ), "Oversized permit lifetime rejected");

        check(WelcomeLaunchPolicy.validServerPrice(
            "TRY",9999,99990000L
        ), "Bronze price");

        check(WelcomeLaunchPolicy.validServerPrice(
            "TRY",24999,249990000L
        ), "Silver price");

        check(WelcomeLaunchPolicy.validServerPrice(
            "TRY",49999,499990000L
        ), "Gold price");

        check(!WelcomeLaunchPolicy.validServerPrice(
            "TRY",49999,1L
        ), "Manipulated price rejected");

        check(WelcomeLaunchPolicy.matchesPlayPrice(
            "TRY",499990000L,"TRY",499990000L
        ), "Matching Google Play price");

        check(!WelcomeLaunchPolicy.matchesPlayPrice(
            "TRY",499990000L,"USD",499990000L
        ), "Wrong currency rejected");

        check(!WelcomeLaunchPolicy.matchesPlayPrice(
            "TRY",499990000L,"TRY",599990000L
        ), "Google Play price mismatch rejected");

        check(WelcomeLaunchPolicy.matchesAznPrice(
            3490000L, "AZN", 3490000L
        ), "AZN bronze exact price");

        check(WelcomeLaunchPolicy.matchesAznPrice(
            8490000L, "AZN", 8490000L
        ), "AZN silver exact price");

        check(WelcomeLaunchPolicy.matchesAznPrice(
            16990000L, "AZN", 16990000L
        ), "AZN gold exact price");

        check(!WelcomeLaunchPolicy.matchesAznPrice(
            3490000L, "USD", 3490000L
        ), "Foreign currency rejected");

        check(!WelcomeLaunchPolicy.matchesAznPrice(
            3490000L, "AZN", 10000L
        ), "Lower price rejected");

        check(!WelcomeLaunchPolicy.matchesAznPrice(
            3490000L, "AZN", 4490000L
        ), "Higher price rejected");

        check(!WelcomeLaunchPolicy.validAznPrice(
            0L
        ), "Disabled AZN rejected");

        check(!WelcomeLaunchPolicy.validAznPrice(
            -3490000L
        ), "Negative price rejected");

        if (passed != 34)
            throw new AssertionError("Test count mismatch");

        System.out.println(
            "=== WELCOME LAUNCH POLICY: 34/34 PASS ==="
        );
    }
}
