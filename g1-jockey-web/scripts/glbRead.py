import json,struct,numpy as np
CT={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
def load(fn):
    b=open(fn,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; g=json.loads(b[20:20+n])
    o=20+n; bl=struct.unpack('<I',b[o:o+4])[0]; bin_=b[o+8:o+8+bl]
    def acc(i):
        a=g['accessors'][i]; bv=g['bufferViews'][a['bufferView']]; dt=np.dtype(CT[a['componentType']]); c=NC[a['type']]
        st=bv.get('byteStride',0) or dt.itemsize*c; off=bv.get('byteOffset',0)+a.get('byteOffset',0)
        raw=np.frombuffer(bin_,dtype=np.uint8,count=st*(a['count']-1)+dt.itemsize*c,offset=off)
        arr=np.lib.stride_tricks.as_strided(raw.view(dt) if st==dt.itemsize*c else raw,shape=(a['count'],c)) if st==dt.itemsize*c else np.stack([np.frombuffer(bin_,dtype=dt,count=c,offset=off+k*st) for k in range(a['count'])])
        arr=np.array(arr,dtype=dt).reshape(a['count'],c)
        if a.get('normalized'): arr=arr.astype(np.float32)/np.iinfo(dt).max
        return arr
    return g,acc
