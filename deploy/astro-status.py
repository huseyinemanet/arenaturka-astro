#!/usr/bin/env python3
"""Read-only host probes. Export only allowlisted metrics for authenticated Studio."""
import json, os, re, shutil, subprocess, tempfile, time, urllib.request
from datetime import datetime, timezone
from pathlib import Path

APP = Path('/opt/arenaturka-astro')

def command(*args):
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=5)
        return result.returncode, (result.stdout or result.stderr).strip()
    except (OSError, subprocess.TimeoutExpired):
        return -1, ''

def software_versions():
    versions = []
    for key, label, args, pattern in [
        ('nginx', 'Nginx', ['nginx', '-v'], r'nginx/(\d+\.\d+\.\d+)'),
        ('docker', 'Docker Engine', ['docker', 'version', '--format', '{{.Server.Version}}'], r'^(\d+\.\d+\.\d+)'),
        ('compose', 'Docker Compose', ['docker', 'compose', 'version', '--short'], r'v?(\d+\.\d+\.\d+)'),
    ]:
        code, value = command(*args)
        match = re.search(pattern, value) if code == 0 else None
        row = {'key': key, 'label': label, 'installed': match.group(1) if match else None}
        if key in ('nginx', 'docker'):
            row['package'] = package_status('nginx' if key == 'nginx' else 'docker.io')
        versions.append(row)
    return versions

def package_status(name):
    code, installed = command('dpkg-query', '-W', '-f=${Version}', name)
    status, policy = command('apt-cache', 'policy', name)
    candidate = re.search(r'^\s*Candidate:\s*(\S+)', policy, re.MULTILINE)
    if code or status or not candidate or candidate.group(1) == '(none)':
        return {'name': name, 'verified': False}
    candidate = candidate.group(1)
    newer, _ = command('dpkg', '--compare-versions', candidate, 'gt', installed)
    equal, _ = command('dpkg', '--compare-versions', candidate, 'eq', installed)
    return {'name': name, 'installed': installed, 'candidate': candidate,
            'verified': newer == 0 or equal == 0, 'updateAvailable': newer == 0}

DRIVE_STATE = Path('/var/lib/arenaturka-drive-backup')

def drive_backup_status(directory=DRIVE_STATE, current=None, timers=None):
    """Allowlisted local evidence from the Drive worker; no OAuth or remote I/O."""
    current = current or datetime.now(timezone.utc)
    result = {'provider': 'google-drive', 'state': 'unknown',
              'detail': 'Google Drive yedekleme durumu doğrulanamadı',
              'createdAt': None, 'retained': None, 'checkedAt': None,
              'integrityAt': None, 'restoreAt': None, 'scheduled': False}
    def load(name):
        value = json.loads((directory / name).read_text())
        if not isinstance(value, dict):
            raise ValueError('Invalid status')
        return value
    def age(value):
        parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
        return (current - parsed).total_seconds()
    def stamp(value):
        if age(value) < -60:
            raise ValueError('Future status')
        return value
    try:
        success, inventory = load('last-success.json'), load('inventory.json')
        created = stamp(success['success_at'])
        stamp(success['verified_at'])
        checked = stamp(inventory['checked_at'])
        snapshots = inventory['snapshots']
        if not isinstance(snapshots, list) or len(snapshots) > 100:
            raise ValueError('Invalid inventory')
        for item in snapshots:
            if not re.fullmatch(r'[0-9a-f]{64}', item['id']):
                raise ValueError('Invalid snapshot')
            stamp(item['time'])
        result.update(createdAt=created, checkedAt=checked,
                      retained=len({item['id'] for item in snapshots}))
        check = load('last-check.json')
        drill = load('last-drill.json')
        result.update(integrityAt=stamp(check['success_at']), restoreAt=stamp(drill['verified_at']))
        if timers is None:
            timers = all(command('systemctl', 'is-active', '--quiet', name + '.timer')[0] == 0
                         for name in ('arenaturka-drive-backup', 'arenaturka-drive-backup-check', 'arenaturka-drive-backup-watch'))
        result['scheduled'] = timers is True
        failures = [load('failure-' + name + '.json').get('active') is True
                    for name in ('backup', 'check', 'drill')]
        # A status refresh is optional, but a failed refresh must not look healthy.
        if (directory / 'failure-status.json').exists():
            failures.append(load('failure-status.json').get('active') is True)
        if any(failures):
            result.update(state='warning', detail='Yedekleme veya doğrulama hatası var')
        elif not timers:
            result.update(state='warning', detail='Yedekleme veya kontrol zamanlayıcısı kapalı')
        elif not any(item['id'] == success['snapshot'] for item in snapshots):
            result.update(state='warning', detail='Son başarılı yedek Drive listesinde doğrulanamadı')
        elif age(created) > 30 * 3600 or age(checked) > 30 * 3600:
            result.update(state='warning', detail='Yedek veya Drive sürüm listesi 30 saatten eski')
        elif age(result['integrityAt']) > 8 * 86400 or age(result['restoreAt']) > 35 * 86400:
            result.update(state='warning', detail='Depo kontrolü veya geri yükleme testi gecikti')
        else:
            result.update(state='ok', detail='Drive yedeği indirildi ve doğrulandı')
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        # Keep the rest of host health available even when backup metadata is bad.
        result.update(state='unknown', detail='Google Drive yedekleme durumu doğrulanamadı')
    return result

CPU_HISTORY_SECONDS = 24 * 3600
CPU_MAX_GAP_SECONDS = 300

def read_cpu_counters(text=None):
    fields = (text if text is not None else Path('/proc/stat').read_text()).splitlines()[0].split()
    if fields[0] != 'cpu':
        raise ValueError('Unexpected /proc/stat')
    values = [int(value) for value in fields[1:9]]
    values += [0] * (8 - len(values))
    return sum(values), values[3] + values[4]

def _cpu_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value == value

def cpu_status(path, now, counters):
    """Return recent host CPU use from cumulative counters.

    A usable sample needs the previous run, so the first run after install
    only stores a baseline. History is kept outside the web-readable status
    file and bounded to 24 hours of one-minute averages.
    """
    total, idle = counters
    try:
        state = json.loads(Path(path).read_text())
        if not isinstance(state, dict):
            state = {}
    except (OSError, ValueError):
        state = {}
    samples = [item for item in state.get('samples', []) if isinstance(item, list) and len(item) == 2
               and all(_cpu_number(value) for value in item) and 0 <= now - item[0] <= CPU_HISTORY_SECONDS]
    percent = None
    previous = state.get('last')
    try:
        elapsed = now - previous['at']
        delta_total, delta_idle = total - previous['total'], idle - previous['idle']
        if 0 < elapsed <= CPU_MAX_GAP_SECONDS and delta_total > 0 and 0 <= delta_idle <= delta_total:
            percent = round(100 * (delta_total - delta_idle) / delta_total, 1)
            samples.append([now, percent])
    except (KeyError, TypeError):
        pass
    try:
        target = Path(path)
        fd, temporary = tempfile.mkstemp(prefix='.cpu-history-', dir=target.parent)
        try:
            with os.fdopen(fd, 'w') as handle:
                json.dump({'last': {'at': now, 'total': total, 'idle': idle}, 'samples': samples}, handle)
            os.chmod(temporary, 0o600)
            os.replace(temporary, target)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
    except OSError:
        pass  # Metrics remain available even if history cannot be persisted.
    def summary(window):
        values = [value for at, value in samples if now - at <= window]
        return (round(sum(values) / len(values), 1), max(values)) if values else (None, None)
    average1h, peak1h = summary(3600)
    average24h, peak24h = summary(CPU_HISTORY_SECONDS)
    if percent is None and average24h is None:
        return None
    return {'percent': percent, 'average1h': average1h, 'peak1h': peak1h,
            'average24h': average24h, 'peak24h': peak24h, 'samples': len(samples)}

def collect():
    disk = shutil.disk_usage(APP / 'data')
    memory = {}
    for line in Path('/proc/meminfo').read_text().splitlines():
        key, value = line.split(':', 1)
        if key in ('MemTotal', 'MemAvailable'):
            memory[key] = int(value.split()[0]) * 1024
    checks = []
    for service, label in [('nginx', 'Nginx'), ('docker', 'Docker')]:
        code, _ = command('systemctl', 'is-active', '--quiet', service)
        checks.append({'label': label, 'state': 'ok' if code == 0 else 'error', 'detail': 'Çalışıyor' if code == 0 else 'Çalışmıyor veya okunamadı'})
    routing = Path('/etc/nginx/conf.d/arenaturka-active.conf')
    green = routing.exists() and 'server 127.0.0.1:14322;' in routing.read_text()
    services = [('green' if green else 'web', 'Astro uygulaması')]
    try:
        lines = (APP / 'deploy/runtime.env').read_text().splitlines()
        stages = [('seo', 'SEO veri toplama'), ('background', 'Arka plan işlemleri'),
                  ('mail', 'E-posta gönderimi'), ('payment', 'Ödeme kontrolleri')]
        for index, (role, _) in enumerate(stages):
            if f'ARENA_LAYOUT={role}' in lines:
                services.extend(stages[:index + 1])
                break
    except OSError:
        checks.append({'label': 'Servis yapılandırması', 'state': 'unknown', 'detail': 'Durum okunamadı'})
    for role, label in services:
        code, output = command('docker', 'inspect', '--format', '{{json .State}}', f'arenaturka-astro-{role}-1')
        try:
            state = json.loads(output) if code == 0 else {}
            healthy = state.get('Running') and state.get('Health', {}).get('Status') == 'healthy'
            checks.append({'label': label, 'state': 'ok' if healthy else 'error', 'detail': 'Çalışıyor' if healthy else 'Çalışmıyor veya sağlıksız'})
        except (ValueError, TypeError):
            checks.append({'label': label, 'state': 'unknown', 'detail': 'Durum okunamadı'})
    try:
        with urllib.request.urlopen('http://127.0.0.1:14322/' if green else 'http://127.0.0.1:14321/', timeout=5) as response:
            ok = response.status == 200
        checks.append({'label': 'Site HTTP yanıtı', 'state': 'ok' if ok else 'error', 'detail': 'HTTP 200' if ok else 'Beklenmeyen HTTP yanıtı'})
    except Exception:
        checks.append({'label': 'Site HTTP yanıtı', 'state': 'error', 'detail': 'Uygulamaya erişilemiyor'})
    backup = drive_backup_status()
    try:
        cpu = cpu_status(APP / 'data/.cpu-history.json', time.time(), read_cpu_counters())
    except (OSError, ValueError, IndexError):
        cpu = None
    return {'schema': 1, 'collectedAt': datetime.now(timezone.utc).isoformat(),
            'disk': {'total': disk.total, 'used': disk.used, 'free': disk.free},
            'memory': {'total': memory['MemTotal'], 'available': memory['MemAvailable']},
            'uptimeSeconds': float(Path('/proc/uptime').read_text().split()[0]),
            'software': software_versions(), 'cpuCount': os.cpu_count(), 'load1': os.getloadavg()[0], 'load5': os.getloadavg()[1], 'load15': os.getloadavg()[2], 'cpu': cpu, 'checks': checks, 'backup': backup}

def main():
    data = json.dumps(collect(), ensure_ascii=False)
    target = APP / 'data/technical-status.json'
    fd, temporary = tempfile.mkstemp(prefix='.technical-status-', dir=target.parent)
    try:
        with os.fdopen(fd, 'w') as handle:
            handle.write(data)
        os.chown(temporary, 1000, 1000)
        os.chmod(temporary, 0o600)
        os.replace(temporary, target)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)

if __name__ == '__main__':
    main()
