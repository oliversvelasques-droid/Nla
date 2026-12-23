import struct,json,sys,io
from PIL import Image
def shrink(src,dst,mx=256,quant=True):
    d=open(src,'rb').read();l=struct.unpack('<I',d[12:16])[0];j=json.loads(d[20:20+l]);o=20+l
    bl=struct.unpack('<I',d[o:o+4])[0];bin_=d[o+8:o+8+bl]
    # reconstruir buffer: copiar bufferViews, trocando imagens
    imgs={im['bufferView']:im for im in j.get('images',[]) if 'bufferView' in im}
    out=bytearray();nbv=[]
    for i,bv in enumerate(j['bufferViews']):
        data=bin_[bv.get('byteOffset',0):bv.get('byteOffset',0)+bv['byteLength']]
        if i in imgs:
            im=Image.open(io.BytesIO(data));im.load()
            if max(im.size)>mx:
                r=mx/max(im.size);im=im.resize((max(1,int(im.width*r)),max(1,int(im.height*r))),Image.LANCZOS)
            alpha=im.mode in('RGBA','LA','P') and 'A' in im.convert('RGBA').getbands() and im.convert('RGBA').getchannel('A').getextrema()[0]<255
            b=io.BytesIO()
            if alpha:im.convert('RGBA').save(b,'PNG',optimize=True)
            else:
                im=im.convert('RGB')
                if quant:im=im.quantize(128,dither=Image.NONE).convert('RGB')
                im.save(b,'PNG',optimize=True)
            data=b.getvalue();imgs[i]['mimeType']='image/png'
        while len(out)%4:out.append(0)
        n=dict(bv);n['byteOffset']=len(out);n['byteLength']=len(data);nbv.append(n);out+=data
    while len(out)%4:out.append(0)
    j['bufferViews']=nbv;j['buffers']=[{'byteLength':len(out)}]
    js=json.dumps(j,separators=(',',':')).encode();js+=b' '*((4-len(js)%4)%4)
    open(dst,'wb').write(b'glTF'+struct.pack('<II',2,12+8+len(js)+8+len(out))+struct.pack('<I',len(js))+b'JSON'+js+struct.pack('<I',len(out))+b'BIN\0'+bytes(out))
    print(dst,len(d)//1024,'->',(12+8+len(js)+8+len(out))//1024,'KB')
if __name__=='__main__':shrink(sys.argv[1],sys.argv[2],int(sys.argv[3]) if len(sys.argv)>3 else 256)
