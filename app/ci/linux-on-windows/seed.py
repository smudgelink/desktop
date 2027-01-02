# Builds the small settings disk the Linux test machine reads at first start.
import sys,io; sys.path.insert(0,sys.argv[1]); import pycdlib
out,ud=sys.argv[2],open(sys.argv[3],'rb').read(); iso=pycdlib.PyCdlib(); iso.new(joliet=3,rock_ridge='1.09',vol_ident='cidata')
for n,b in (('user-data',ud),('meta-data',b'instance-id: smudgel-test\nlocal-hostname: smudgel-test\n')):
    iso.add_fp(io.BytesIO(b),len(b),'/'+n.upper().replace('-','')[:8]+'.;1',rr_name=n,joliet_path='/'+n)
iso.write(out); iso.close()
