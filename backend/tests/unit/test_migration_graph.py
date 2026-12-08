"""Check the full revision graph, which isolated migration tests do not cover."""

from pathlib import Path
import warnings

from alembic.script import ScriptDirectory


def test_migration_revisions_are_unique_and_have_one_head() -> None:
    migrations = Path(__file__).resolve().parents[2] / "migrations"
    scripts = ScriptDirectory(str(migrations))
    with warnings.catch_warnings():
        warnings.simplefilter("error", UserWarning)
        heads = scripts.get_heads()
        assert len(heads) == 1, heads
        revisions = list(scripts.walk_revisions())
    assert revisions[0].revision == heads[0]
    ownership = scripts.get_revision("f8a0b2c4d6e8")
    assert ownership is not None
    assert ownership.down_revision == "e7f9a1b3c5d7"
