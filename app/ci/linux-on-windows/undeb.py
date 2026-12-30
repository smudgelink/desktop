import sys,os,io,tarfile
sys.path.insert(0,sys.argv[3]); import zstandard
src,out=sys.argv[1],os.path.abspath(sys.argv[2]); os.makedirs(out,exist_ok=True); links=[]; n=0
for f in sorted(os.listdir(src)):
    b=open(os.path.join(src,f),'rb').read(); p=8
    while p<len(b):
        name=b[p:p+16].decode().strip().rstrip('/'); size=int(b[p+48:p+58]); d=b[p+60:p+60+size]; p+=60+size+(size&1)
        if not name.startswith('data.tar'): continue
        raw=zstandard.ZstdDecompressor().stream_reader(io.BytesIO(d)).read() if name.endswith('zst') else None
        t=tarfile.open(fileobj=io.BytesIO(raw or d))
        for m in t:
            r=os.path.normpath(m.name).replace('\\','/')
            if r.startswith('..') or not (r.startswith('usr/lib') or r.startswith('usr/share/pkgconfig') or r.startswith('lib/')) : continue
            if r.startswith('lib/'): r='usr/'+r
            q=os.path.join(out,r)
            if m.isfile(): os.makedirs(os.path.dirname(q),exist_ok=True); open(q,'wb').write(t.extractfile(m).read()); n+=1
            elif m.issym(): links.append((q,m.linkname))
import shutil
for _ in range(4): # Windows has no plain symlinks: copy the target instead
    left=[]
    for q,l in links:
        s=os.path.join(out,('usr'+l if l.startswith('/lib') else l.lstrip('/'))) if l.startswith('/') else os.path.normpath(os.path.join(os.path.dirname(q),l))
        if os.path.isfile(s): os.makedirs(os.path.dirname(q),exist_ok=True); shutil.copyfile(s,q)
        elif not os.path.isdir(s): left.append((q,l))
    links=left
print(n,'files,',len(links),'links left',[os.path.basename(a) for a,_ in links if a.endswith('.so')][:10])
