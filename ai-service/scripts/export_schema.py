"""Print the versioned private bundle JSON Schema to stdout."""

import json

from research.dataset import Manifest

if __name__ == "__main__":
    print(json.dumps(Manifest.model_json_schema(), indent=2, ensure_ascii=True))
