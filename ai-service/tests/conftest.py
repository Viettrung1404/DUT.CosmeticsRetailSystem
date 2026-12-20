import pytest

from research.dataset import load_manifest
from research.runner import DEFAULT


@pytest.fixture
def manifest():
    return load_manifest(DEFAULT)


@pytest.fixture
def task(manifest):
    return lambda name: next(t for t in manifest.tasks if t.taskId == name)
