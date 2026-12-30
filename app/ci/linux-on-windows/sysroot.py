# Fetches the Ubuntu 22.04 development packages the Linux build links against. Checks each file's SHA-256 from the archive index.
import urllib.request,lzma,re,sys,os,hashlib,concurrent.futures as F
B='http://archive.ubuntu.com/ubuntu/';D=sys.argv[1];os.makedirs(D,exist_ok=True);P={};V={}
def get(u):
    for i in range(3):
        try: return urllib.request.urlopen(u,timeout=60).read()
        except Exception as e: err=e
    raise err
urls=[f'dists/{s}/{c}/binary-amd64/Packages.xz' for s in('jammy','jammy-updates') for c in('main','universe')]
with F.ThreadPoolExecutor(4) as ex: idx=list(ex.map(lambda u:lzma.decompress(get(B+u)).decode('utf8','replace'),urls))
for t in idx:
    for s in t.split('\n\n'):
        f=dict(re.findall(r'^([A-Z][\w-]*): (.*)$',s,re.M))
        if 'Package' in f:
            P[f['Package']]=f
            for v in re.findall(r'([\w.+-]+)(?: \([^)]*\))?(?:,|$)',f.get('Provides','')): V.setdefault(v,f['Package'])
want=sys.argv[2:];seen={};SKIP=re.compile(r'^(libc6|libc6-dev|gcc.*|g\+\+.*|cpp.*|python3.*|perl.*|dpkg.*|debconf.*|systemd.*|init.*|.*-doc|adwaita.*|humanity.*|ubuntu-mono|fonts.*|libllvm.*|libgl1-mesa-dri|libicu-dev|mesa.*|linux-libc-dev|libc-bin|libcrypt.*|binutils.*|make|tzdata|gstreamer1.0-plugins.*|xdg-desktop.*|pipewire.*)$')
while want:
    n=want.pop()
    n=n if n in P else V.get(n,n)
    if n in seen or n not in P or SKIP.match(n): continue
    seen[n]=P[n]
    for d in (P[n].get('Depends','')+','+P[n].get('Pre-Depends','')).split(','):
        d=d.split('|')[0].strip().split(' ')[0].split(':')[0]
        if d: want.append(d)
print(len(seen),'packages',sum(int(f['Size']) for f in seen.values())//2**20,'MB')
def dl(f):
    p=os.path.join(D,os.path.basename(f['Filename']))
    if not os.path.exists(p):
        b=get(B+f['Filename']); assert hashlib.sha256(b).hexdigest()==f['SHA256'],f['Package']; open(p,'wb').write(b)
with F.ThreadPoolExecutor(8) as ex: list(ex.map(dl,seen.values()))
print('all fetched, checksums match')
