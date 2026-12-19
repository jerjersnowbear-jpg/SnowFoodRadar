package com.snowmastered.foodradar;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.os.SystemClock;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Optional English model; audio never leaves the phone. Only the model ZIP is downloaded. */
final class SpeechWork {
    private static final String MODEL="vosk-model-small-en-us-0.15";
    private static final String MODEL_URL="https://alphacephei.com/vosk/models/"+MODEL+".zip";
    private static final long ZIP_MAX=64L*1024*1024, EXPANDED_MAX=200L*1024*1024;
    private static final long DECODE_MS=90_000, MAX_AUDIO_US=180_000_000L;
    private SpeechWork(){}
    private static File dir(Context c){return new File(c.getNoBackupFilesDir(),"speech");}
    private static File model(Context c){return new File(dir(c),MODEL);}
    static boolean ready(Context c){File m=model(c);return new File(m,"am/final.mdl").isFile()&&new File(m,"conf/model.conf").isFile()&&new File(m,".ready").isFile();}
    private static void delete(File f){if(f.isDirectory()){File[] a=f.listFiles();if(a!=null)for(File x:a)delete(x);}f.delete();}
    static synchronized void remove(Context c){delete(model(c));}
    static synchronized void prepare(Context c)throws Exception{
        if(ready(c))return;
        File parent=dir(c);if(!parent.exists()&&!parent.mkdirs())throw new IOException("Could not create model folder");
        if(parent.getUsableSpace()<250L*1024*1024)throw new IOException("Free at least 250 MB for the speech model");
        File temp=new File(parent,"staging");delete(temp);if(!temp.mkdirs())throw new IOException("Could not stage model");
        HttpURLConnection conn=null;long deadline=SystemClock.elapsedRealtime()+240_000;
        try{
            // Fixed official HTTPS model. No redirects to arbitrary sites or user-provided URL.
            conn=(HttpURLConnection)new URL(MODEL_URL).openConnection();conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);conn.setReadTimeout(20000);
            if(conn.getResponseCode()!=200)throw new IOException("Model download unavailable; try again later");
            if(conn.getContentLengthLong()>ZIP_MAX)throw new IOException("Unexpected model size");
            File zip=new File(temp,"download.zip");
            byte[] buf=new byte[32768]; long bytes=0;
            try(InputStream in=conn.getInputStream();OutputStream out=new FileOutputStream(zip)){
                for(int n;(n=in.read(buf))!=-1;){bytes+=n;if(bytes>ZIP_MAX||SystemClock.elapsedRealtime()>deadline)throw new IOException("Model download exceeded limit");out.write(buf,0,n);}
            }
            final String base=temp.getCanonicalPath()+File.separator;long expanded=0;int entries=0;
            try(ZipInputStream in=new ZipInputStream(new BufferedInputStream(new FileInputStream(zip)))){
                for(ZipEntry e;(e=in.getNextEntry())!=null;){
                    if(++entries>1000||SystemClock.elapsedRealtime()>deadline)throw new IOException("Invalid model archive");
                    if(!e.getName().startsWith(MODEL+"/")&&!e.getName().equals(MODEL))throw new IOException("Unexpected model entry");
                    File f=new File(temp,e.getName());if(!f.getCanonicalPath().startsWith(base))throw new IOException("Unsafe model archive");
                    if(e.isDirectory()){if(!f.exists()&&!f.mkdirs())throw new IOException("Could not unpack model");continue;}
                    File folder=f.getParentFile();if(!folder.exists()&&!folder.mkdirs())throw new IOException("Could not unpack model");
                    try(OutputStream out=new FileOutputStream(f)){for(int n;(n=in.read(buf))!=-1;){expanded+=n;if(expanded>EXPANDED_MAX||SystemClock.elapsedRealtime()>deadline)throw new IOException("Model too large");out.write(buf,0,n);}}
                }
            }
            File staged=new File(temp,MODEL);
            Model check=new Model(staged.getAbsolutePath());
            check.close(); // validate before installing
            if(!new File(staged,".ready").createNewFile())throw new IOException("Model marker could not be saved");
            delete(model(c));if(!staged.renameTo(model(c)))throw new IOException("Could not install model");
        }finally{if(conn!=null)conn.disconnect();delete(temp);}
    }
    private static void append(StringBuilder out,String json)throws Exception{
        String text=new JSONObject(json).optString("text","").trim();
        if(!text.isEmpty()&&out.length()<8000){if(out.length()>0)out.append(' ');out.append(text);}
    }
    static synchronized String transcribe(Context c,String token)throws Exception{
        if(!ready(c))return "";
        File f=MediaWork.file(c,token);if(f==null)throw new IOException("Shared video is no longer available");
        MediaExtractor ex=new MediaExtractor();MediaCodec codec=null;
        Recognizer rec=null;Model vosk=null;
        try{
            ex.setDataSource(f.getAbsolutePath());
            MediaFormat fmt=null;
            for(int i=0;i<ex.getTrackCount();i++){MediaFormat x=ex.getTrackFormat(i);String mime=x.getString(MediaFormat.KEY_MIME);if(mime!=null&&mime.startsWith("audio/")){ex.selectTrack(i);fmt=x;break;}}
            if(fmt==null)return "";
            int rate=fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE), channels=fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            fmt.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT);
            codec=MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME));codec.configure(fmt,null,null,0);codec.start();
            vosk=new Model(model(c).getAbsolutePath());
            long deadline=SystemClock.elapsedRealtime()+DECODE_MS;boolean inputDone=false,outputDone=false;
            MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();StringBuilder text=new StringBuilder();
            int phase=0, sampleCount=0, sampleSum=0;
            while(!outputDone&&SystemClock.elapsedRealtime()<deadline&&text.length()<8000){
                if(!inputDone){
                    int idx=codec.dequeueInputBuffer(10000);
                    if(idx>=0){
                        ByteBuffer in=codec.getInputBuffer(idx);if(in==null)throw new IOException("Video decoder input unavailable");in.clear();
                        long time=ex.getSampleTime();int n=time<0||time>MAX_AUDIO_US?-1:ex.readSampleData(in,0);
                        if(n<0){codec.queueInputBuffer(idx,0,0,0,MediaCodec.BUFFER_FLAG_END_OF_STREAM);inputDone=true;}
                        else{codec.queueInputBuffer(idx,0,n,time,0);ex.advance();}
                    }
                }
                int idx=codec.dequeueOutputBuffer(info,10000);
                if(idx==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
                    MediaFormat out=codec.getOutputFormat();rate=out.getInteger(MediaFormat.KEY_SAMPLE_RATE);channels=out.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    if(out.containsKey(MediaFormat.KEY_PCM_ENCODING)&&out.getInteger(MediaFormat.KEY_PCM_ENCODING)!=AudioFormat.ENCODING_PCM_16BIT)throw new IOException("Unsupported audio format");
                    if(rec!=null)throw new IOException("Audio format changed during decoding");
                }else if(idx>=0){
                    try{
                        ByteBuffer out=codec.getOutputBuffer(idx);
                        if(out!=null&&info.size>0&&info.presentationTimeUs<=MAX_AUDIO_US){
                            if(rate<8000||rate>192000||channels<1||channels>8)throw new IOException("Unsupported audio format");
                            if(rec==null)rec=new Recognizer(vosk,16000.0f);
                            out.order(ByteOrder.LITTLE_ENDIAN);out.position(info.offset);out.limit(info.offset+info.size);
                            int frames=out.remaining()/(2*channels);
                            short[] mono=new short[(int)Math.ceil((double)frames*16000/rate)+2];int written=0;
                            for(int i=0;i<frames;i++){int sum=0;for(int j=0;j<channels;j++)sum+=out.getShort();int value=sum/channels;sampleSum+=value;sampleCount++;phase+=16000;while(phase>=rate){short avg=(short)(sampleCount>0?sampleSum/sampleCount:value);mono[written++]=avg;phase-=rate;sampleSum=0;sampleCount=0;}}
                            if(written>0&&rec.acceptWaveForm(mono,written))append(text,rec.getResult());
                        }
                        outputDone=(info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;
                    }finally{codec.releaseOutputBuffer(idx,false);}
                }
            }
            if(rec!=null)append(text,rec.getFinalResult());
            return text.substring(0,Math.min(8000,text.length()));
        }finally{
            if(rec!=null)rec.close();if(vosk!=null)vosk.close();
            if(codec!=null){try{codec.stop();}catch(Exception ignored){}codec.release();}
            ex.release();
        }
    }
}
