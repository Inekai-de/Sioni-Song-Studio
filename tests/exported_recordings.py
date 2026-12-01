"""Check real exported audio independently of the studio's own encoder and metadata reader."""
import argparse,hashlib,io,json,subprocess,tempfile,zipfile
from pathlib import Path

def probe(path):
 return json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(path)]))

def check_mp3(path,kbps,cover):
 info=probe(path);audio,= [s for s in info['streams'] if s['codec_type']=='audio'];assert audio['codec_name']=='mp3' and int(audio['bit_rate'])==kbps*1000,(path,audio)
 attached,=[s for s in info['streams'] if s['disposition'].get('attached_pic')==1];assert attached['codec_name']=='png' and 'front' in attached.get('tags',{}).get('comment','').lower(),attached
 assert info['format']['tags']['title']=='Erstes Licht',info['format']
 data=subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-map','0:v:0','-c','copy','-f','image2pipe','-']);assert data==cover,(path,hashlib.sha256(data).hexdigest());assert path.read_bytes()[:4]==b'ID3\x03';print(f'{path.name} · {kbps} kbit/s · {len(data)} identical PNG bytes · ID3v2.3',flush=True)

if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('directory',type=Path);p.add_argument('generated',type=Path);p.add_argument('custom',type=Path);a=p.parse_args();d=a.directory
 for bitrate in [128,192,320]:check_mp3(d/f'{bitrate}.mp3',bitrate,a.generated.read_bytes())
 with zipfile.ZipFile(d/'album.zip') as archive,tempfile.TemporaryDirectory() as temp:
  assert archive.testzip() is None;items=archive.namelist();assert len(items)==len(set(items)) and all('/' not in n and '\\' not in n for n in items);names=[n for n in items if n.startswith('Erstes Licht')];assert len(names)==2,names
  for filename,img in zip(names,[a.generated,a.custom],strict=True):
   path=Path(temp)/filename;path.write_bytes(archive.read(filename));check_mp3(path,192,img.read_bytes())
 info=probe(d/'video.wav');stream=info['streams'][0];assert int(stream['duration_ts'])==7*int(stream['sample_rate']),stream
 print(f'Video recording · {stream["duration_ts"]} frames at {stream["sample_rate"]} Hz · exactly 7 seconds')
