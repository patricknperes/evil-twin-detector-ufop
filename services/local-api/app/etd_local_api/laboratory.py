"""F04: authenticated research jobs, source installation only. No automatic approvals.
The OS owner is trusted; this is not a sandbox against local file modification.
"""
from __future__ import annotations

import json
import copy
import os
import platform
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from .scientific_export import key_from_env

Operation = Literal['assemble', 'train', 'evaluate-normal', 'evaluate-labeled', 'parity', 'prepare-release', 'pin']
ID = re.compile(r'[0-9a-f]{32}')


class JobInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    operation: Operation
    dataset_id: str | None = Field(default=None, pattern=r'^[0-9a-f]{32}$')
    release_id: str | None = Field(default=None, pattern=r'^[0-9a-f]{32}$')
    profile: Literal['radio_core_v1', 'radio_frequency_v1'] = 'radio_frequency_v1'
    target_far: float = Field(default=.05, ge=.001, le=.25)
    session_ids: list[str] = Field(default_factory=list, max_length=10000)
    dataset_purpose: Literal['NORMAL_CAMPAIGN', 'CONTROLLED_LAB'] = 'NORMAL_CAMPAIGN'
    confirm: Literal[True]


def now():
    return datetime.now(timezone.utc).isoformat()


def safe(path: Path, base: Path, *, file=False):
    # Reject symlinks/junction escapes along the entire path inside the workspace.
    if not path.is_relative_to(base) or not path.resolve().is_relative_to(base.resolve()):
        raise ValueError('Caminho fora do laboratório')
    for p in (path, *path.parents):
        if p.is_symlink() or getattr(p, 'is_junction', lambda: False)():
            raise ValueError('Links de arquivos não são permitidos')
        if p == base:
            break
    if file and not path.is_file():
        raise ValueError('Arquivo obrigatório ausente: ' + path.name)
    return path


class Laboratory:
    def __init__(self, data_dir: Path, enabled: bool):
        self.root = data_dir / 'laboratory-f04'
        self.exports = data_dir / 'scientific-exports'
        self.enabled = enabled
        self.lock = threading.RLock()
        self.jobs: dict[str, dict] = {}
        self.worker = None
        if not enabled:
            return
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        safe(self.root, self.root)
        for folder in self.root.iterdir():
            if not ID.fullmatch(folder.name):
                continue
            path = safe(folder / 'job.json', self.root)
            if not path.is_file():
                continue
            row = json.loads(path.read_text(encoding='utf-8'))
            if row.get('id') != folder.name:
                continue
            if row['status'] in ('QUEUED', 'RUNNING'):
                row.update(status='INTERRUPTED', finished_at=now(), error='Serviço interrompido; confira recibos antes de repetir.')
                self.save(row)
            self.jobs[folder.name] = row

    def save(self, row):
        path = safe(self.root / row['id'] / 'job.json', self.root)
        temp = safe(path.with_suffix('.tmp'), self.root)
        with temp.open('w', encoding='utf-8') as stream:
            json.dump(row, stream, ensure_ascii=False, allow_nan=False, indent=2)
        os.replace(temp, path)

    def snapshot(self):
        with self.lock:
            return {'enabled': self.enabled, 'workspace': str(self.root) if self.enabled else None,
                    'jobs': copy.deepcopy(sorted(self.jobs.values(), key=lambda x: x['created_at'], reverse=True)[:200])}

    def finished(self, id, operation):
        job = self.jobs.get(id or '')
        if not job or job['operation'] != operation or job['status'] != 'SUCCEEDED':
            raise ValueError('Selecione uma execução concluída: ' + operation)
        return job

    def start(self, spec: JobInput):
        with self.lock:
            if not self.enabled:
                raise HTTPException(503, 'LAB_SOURCE_INSTALLATION_REQUIRED')
            if self.worker and self.worker.is_alive():
                raise HTTPException(409, 'LAB_BUSY')
            if len(self.jobs) >= 200:
                raise HTTPException(409, 'LAB_JOB_LIMIT')
            try:
                if spec.operation != 'assemble':
                    dataset = self.finished(spec.dataset_id, 'assemble')
                    if (dataset.get('result') or {}).get('dataset_purpose') != 'NORMAL_CAMPAIGN':
                        raise ValueError('Selecione um dataset montado explicitamente para campanha normal')
                if spec.operation not in ('assemble', 'train'):
                    release = self.finished(spec.release_id, 'train')
                    if release['dataset_id'] != spec.dataset_id:
                        raise ValueError('Dataset e modelo não correspondem')
                if spec.operation == 'assemble' and (not spec.session_ids or len(set(spec.session_ids)) != len(spec.session_ids) or any(not re.fullmatch('[0-9a-f]{64}', s) for s in spec.session_ids)):
                    raise ValueError('Selecione IDs pseudônimos de sessões exportadas, sem duplicatas')
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from exc
            id = uuid4().hex
            folder = self.root / id
            folder.mkdir(mode=0o700)
            row = {'id': id, 'operation': spec.operation, 'dataset_id': spec.dataset_id,
                   'release_id': spec.release_id, 'status': 'QUEUED', 'created_at': now(),
                   'finished_at': None, 'error': None, 'result': None,
                   'parameters': spec.model_dump(mode='json')}
            self.save(row)
            self.jobs[id] = row
            self.worker = threading.Thread(target=self.run, args=(row, spec), daemon=True)
            self.worker.start()
            return {'id': id}

    def run(self, row, spec):
        with self.lock:
            row.update(status='RUNNING')
            self.save(row)
        try:
            result = self.execute(row['id'], spec)
            if spec.operation in ('evaluate-normal','evaluate-labeled','parity'):
                from research.training.gates import sha256
                result['artifact_hashes'] = {p.name:sha256(p) for p in (self.root / row['id'] / 'artifacts').iterdir() if p.is_file()}
            with self.lock:
                row.update(status='SUCCEEDED', result=result, finished_at=now())
                self.save(row)
        except Exception as exc:
            # Do not publish raw exception text that may contain private observations.
            message = str(exc) if isinstance(exc, (ValueError, FileNotFoundError)) else type(exc).__name__
            # Local admin only; bound output and avoid traceback.
            with self.lock:
                row.update(status='FAILED', error=message[:600], finished_at=now(), result=None)
                self.save(row)

    def execute(self, id, spec):
        out = safe(self.root / id / 'artifacts', self.root)
        op = spec.operation
        if op == 'assemble':
            from research.datasets.pipeline.local_collection import assemble
            result = assemble(self.exports, out, key_from_env(), spec.session_ids, purpose=spec.dataset_purpose)
            return {k: v for k, v in result.items() if k != 'output'}
        data = safe(self.root / spec.dataset_id / 'artifacts', self.root)
        def required(folder, filename):
            return safe(folder / filename, self.root, file=True)
        args = dict(records=required(data, 'records.jsonl'), quality=required(data, 'quality.json'),
                    manifest=required(data, 'manifest.json'), approval=required(data, 'approval.json'),
                    split_dir=safe(data / 'splits', self.root))
        for name in ('development_assignments.json', 'test_normal_SEALED.json'):
            required(args['split_dir'], name)
        if op == 'train':
            if (args['split_dir'] / 'TEST_NORMAL_ACCESS_LOCK.json').exists() or any(
                    j['dataset_id'] == spec.dataset_id and list((self.root / j['id'] / 'review').glob('LABELED_TEST_ACCESS_*.json'))
                    for j in self.jobs.values() if j['operation'] == 'train'):
                raise ValueError('Teste reservado já aberto; novo treinamento bloqueado')
            from research.training.experiments import train_release
            result = train_release(**args, output_dir=out, profile=spec.profile, target_normal_false_alert=spec.target_far)
            from research.training.gates import sha256
            (self.root / id / 'review').mkdir(mode=0o700)
            return {'status': result['status'], 'selected_candidate': result['selected_candidate'],
                    'selected_threshold': result['selected_threshold'],
                    'hashes': {p.name: sha256(p) for p in out.iterdir() if p.is_file()}}
        release = safe(self.root / spec.release_id / 'artifacts', self.root)
        from research.training.gates import sha256
        # Only releases produced by this service; never deserialize arbitrary imported joblib.
        hashes = self.finished(spec.release_id, 'train')['result']['hashes']
        for name, digest in hashes.items():
            if sha256(required(release, name)) != digest:
                raise ValueError('Artefato congelado alterado: ' + name)
        review = safe(self.root / spec.release_id / 'review', self.root)
        if op in ('evaluate-normal','evaluate-labeled'):
            normal_lock = args['split_dir'] / 'TEST_NORMAL_ACCESS_LOCK.json'
            if normal_lock.exists():
                if json.loads(normal_lock.read_text(encoding='utf-8'))['release_manifest_sha256'] != hashes['model_manifest.json']:
                    raise ValueError('Teste normal já vinculado a outro modelo')
            for j in self.jobs.values():
                if j['operation']=='train' and j['dataset_id']==spec.dataset_id and j['id']!=spec.release_id and list((self.root / j['id'] / 'review').glob('LABELED_TEST_ACCESS_*.json')):
                    raise ValueError('Teste rotulado já vinculado a outro modelo')
        if op == 'evaluate-normal':
            from research.evaluation.sealed_test import evaluate_normal_test
            evaluate_normal_test(**args, release_dir=release, authorization=required(review, 'test_authorization.json'), output_dir=out, trust_local_joblib=True)
            return json.loads(required(out, 'normal_test_evaluation.json').read_text(encoding='utf-8'))
        if op == 'evaluate-labeled':
            labeled = required(review, 'labeled_records.jsonl')
            lock_name = 'LABELED_TEST_ACCESS_' + sha256(labeled) + '.json'
            if any((self.root / j['id'] / 'review' / lock_name).exists() for j in self.jobs.values() if j['operation']=='train'):
                raise ValueError('Fonte rotulada já aberta no laboratório')
            from research.evaluation.labeled_test import evaluate_labeled
            return evaluate_labeled(**args, release_dir=release, labeled_records=labeled,
                                    labeled_quality=required(review, 'labeled_quality.json'), review_path=required(review, 'labeled_review.json'),
                                    output=out / 'labeled_test_evaluation.json', trust_local_joblib=True)
        if op == 'parity':
            if any(j['operation']=='parity' and j['release_id']==spec.release_id and j['status']=='SUCCEEDED' for j in self.jobs.values()):
                raise ValueError('Paridade já concluída para este modelo')
            from scripts.verify_frozen_desktop_runtime import verify
            out.mkdir(mode=0o700)
            result = verify(release=release, output=out / 'desktop_parity.json', trust_local_joblib=True)
            if result['status'] != 'DESKTOP_NUMERIC_PARITY_PASSED':
                raise ValueError('Paridade numérica não aprovada')
            return result
        if op == 'pin':
            from .inference import PIN_FILE, validate_release_for_promotion
            candidates = [j for j in self.jobs.values() if j['release_id']==spec.release_id and j['operation']=='prepare-release' and j['status']=='SUCCEEDED']
            if len(candidates) != 1:
                raise ValueError('Exatamente uma release revisada exigida')
            promoted = safe(self.root / candidates[0]['id'] / 'artifacts', self.root)
            digest = candidates[0]['result']['manifest_sha256']
            for name, expected in candidates[0]['result']['artifact_hashes'].items():
                if sha256(required(promoted, name)) != expected:
                    raise ValueError('Release revisada alterada: ' + name)
            approval = json.loads(required(review, 'pin_review.json').read_text(encoding='utf-8'))
            if approval.get('release_manifest_sha256') != digest or approval.get('desktop_scientifically_reviewed') is not True or not str(approval.get('reviewer') or '').strip():
                raise ValueError('Revisão explícita de ativação ausente ou incompatível')
            manifest, _, _ = validate_release_for_promotion(promoted, digest)
            pin = safe(self.root.parent / PIN_FILE, self.root.parent)
            # Exclusive create; existing model is never replaced implicitly.
            temp = pin.with_name(pin.name + '.' + id + '.pending')
            try:
                with temp.open('x', encoding='utf-8') as stream:
                    json.dump({'release_dir':str(promoted.resolve()), 'manifest_sha256':digest}, stream)
                    stream.flush(); os.fsync(stream.fileno())
                if os.name != 'nt':
                    temp.chmod(0o600)
                os.link(temp, pin)
            finally:
                temp.unlink(missing_ok=True)
            return {'status':'PINNED_NOT_RUNTIME_VALIDATED', 'model_id':manifest.model_id,
                    'manifest_sha256':digest, 'restart_required':True}
        from scripts.prepare_reviewed_desktop_release import prepare
        if any(j['operation']=='prepare-release' and j['release_id']==spec.release_id and j['status']=='SUCCEEDED' for j in self.jobs.values()):
            raise ValueError('Release revisada já preparada')
        evidence = {}
        for operation, filename, param in [('evaluate-normal','normal_test_evaluation.json','normal'),
                                          ('evaluate-labeled','labeled_test_evaluation.json','labeled'),
                                          ('parity','desktop_parity.json','parity')]:
            candidates = [j for j in self.jobs.values() if j['release_id']==spec.release_id and j['operation']==operation and j['status']=='SUCCEEDED']
            if len(candidates) != 1:
                raise ValueError('Exatamente uma evidência concluída exigida: ' + operation)
            evidence[param] = required(self.root / candidates[0]['id'] / 'artifacts', filename)
            if sha256(evidence[param]) != candidates[0]['result']['artifact_hashes'][filename]:
                raise ValueError('Evidência alterada: ' + filename)
        result = prepare(release=release, **evidence, review=required(review,'desktop_review.json'),
                         platform={'Windows':'WINDOWS','Linux':'LINUX'}[platform.system()], output=out)
        return {**{k:v for k,v in result.items() if k != 'release_dir'}, 'artifact_hashes':{p.name:sha256(p) for p in out.iterdir() if p.is_file()}}


def build_laboratory_router():
    router = APIRouter(prefix='/api/v1/laboratory')
    @router.get('/jobs')
    def list_jobs(request: Request):
        return request.app.state.laboratory.snapshot()
    @router.post('/jobs', status_code=202)
    def start_job(body: JobInput, request: Request):
        return request.app.state.laboratory.start(body)
    return router
