import ast
import unittest
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[2]

KEYS = {
    "bayi",
    "bayi-ara",
    "support-assign",
    "dealer-revoke",
}


class AdminDealerCatalogTests(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        path = ROOT / "backend/app/admin_workspace.py"
        tree = ast.parse(path.read_text())

        nodes = [
            n for n in tree.body
            if (
                isinstance(n, ast.Assign)
                and any(
                    isinstance(t, ast.Name)
                    and t.id == "CATALOG"
                    for t in n.targets
                )
            ) or (
                isinstance(n, ast.FunctionDef)
                and n.name == "catalog"
            )
        ]

        cls.ns = {
            "ALL": ("SA", "UA", "FA", "DA"),
            "REVIEW": ("FA", "DA"),
            "DA": ("DA",),
            "settings": SimpleNamespace(
                security_owner_public_id=None
            ),
        }

        exec(
            compile(
                ast.Module(
                    body=nodes,
                    type_ignores=[]
                ),
                str(path),
                "exec"
            ),
            cls.ns
        )

    def allowed(self, role):
        user = SimpleNamespace(public_id="TEST")
        return {
            item["key"]
            for item in self.ns["catalog"](user, role)
        }

    def test_da_tools_visible(self):
        self.assertTrue(KEYS <= self.allowed("DA"))

    def test_sa_denied(self):
        self.assertFalse(KEYS & self.allowed("SA"))

    def test_ua_denied(self):
        self.assertFalse(KEYS & self.allowed("UA"))

    def test_fa_denied(self):
        self.assertFalse(KEYS & self.allowed("FA"))

    def test_no_duplicate_catalog_keys(self):
        keys = [row[0] for row in self.ns["CATALOG"]]
        self.assertEqual(len(keys), len(set(keys)))

    def test_existing_frontend_buttons(self):
        js = (
            ROOT / "frontend/admin-live.js"
        ).read_text()

        for key in KEYS:
            self.assertIn(f'data-a="{key}"', js)


if __name__ == "__main__":
    unittest.main()
