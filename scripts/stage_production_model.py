"""Operator-side staging: only runtime artifacts, no datasets or evaluation reports."""
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'services/local-api/app'), str(ROOT / 'packages/contracts/python'), str(ROOT)]
from etd_local_api.inference import validate_release_for_promotion
from etd_local_api.production_model import FILES, digest, verify_bundle


def stage(source: Path, expected: str, destination: Path):
    source = Path(source)
    destination = Path(destination)
    if source.resolve() == destination.resolve() or source.resolve() in destination.resolve().parents or destination.resolve() in source.resolve().parents:
        raise ValueError('Source and staging must be separate')
    manifest, _, _ = validate_release_for_promotion(source, expected)
    # Restrict distribution to releases with the explicit local scientific review gate.
    if 'etd_local_scientific_sessions_v1' not in manifest.dataset_manifest_ids:
        raise ValueError('Reviewed local scientific release required')
    if destination.exists():
        shutil.rmtree(destination)
    destination.mkdir(parents=True)
    try:
        for name in FILES:
            if name != 'scientific_provenance.json':
                shutil.copyfile(source / name, destination / name)
        provenance = json.loads((source / 'scientific_provenance.json').read_text(encoding='utf-8'))
        keys = ('feature_schema_sha256', 'development_split_sha256', 'sealed_test_status', 'selected_features', 'packages',
                'feature_profile', 'eligibility_policy', 'primary_algorithm', 'primary_variant',
                'verified_frequency_band', 'target_normal_false_alert_rate')
        runtime = {k: provenance[k] for k in keys}
        runtime['packages'] = {k: runtime['packages'][k] for k in ('scikit-learn', 'numpy')}
        (destination / 'scientific_provenance.json').write_text(json.dumps(runtime, indent=2), encoding='utf-8')
        validate_release_for_promotion(destination, expected, production_verified=True)
        (destination / 'inventory.json').write_text(json.dumps({n: digest(destination/n) for n in FILES}, indent=2), encoding='utf-8')
        verify_bundle(destination)
    except Exception:
        shutil.rmtree(destination)
        raise
