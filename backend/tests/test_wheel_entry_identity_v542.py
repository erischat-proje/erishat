import unittest
from types import SimpleNamespace
from backend.app.wheel_entry_identity import details_for_viewer, wheel_entry

class WheelEntryIdentityTests(unittest.TestCase):
    def setUp(self):
        self.target=SimpleNamespace(id='owner',public_id='0123456789',birth_date='2000-01-01')
        self.title='welcome_wheel_male_dragon_title_v1'

    def project(self, **kw):
        args=dict(private=False,following=False,blocked=False,staff=False,title_key=self.title)
        args.update(kw)
        return details_for_viewer(self.target,'viewer',**args)

    def test_public(self):
        result=self.project()
        self.assertEqual(result['public_id'],'0123456789')
        self.assertEqual(result['title_asset'],self.title)
        self.assertIsInstance(result['age'],int)
        self.assertNotIn('birth_date',result)

    def test_private(self):
        self.assertEqual(self.project(private=True),{})
        self.assertIn('age',self.project(private=True,following=True))

    def test_block_and_staff(self):
        self.assertEqual(self.project(blocked=True,following=True),{})
        self.assertEqual(self.project(staff=True),{})

    def test_no_inferred_title(self):
        self.assertNotIn('title_asset',self.project(title_key=None))
        self.assertNotIn('title_asset',self.project(title_key='https://example.invalid'))

    def test_key_scope(self):
        self.assertTrue(wheel_entry('welcome_wheel_male_dragon_entrance_v1'))
        self.assertFalse(wheel_entry('welcome_male_gold_entrance_v1'))
        self.assertFalse(wheel_entry('welcome_wheel_male_dragon_title_v1'))

if __name__=='__main__': unittest.main()
