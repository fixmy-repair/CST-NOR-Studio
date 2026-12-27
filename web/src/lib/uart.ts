import { CompanionSerialPort, type CompanionPort } from './companionSerial';
import { indexedFailureHint, isVerboseRecord, verboseRecordWarning, parseUartErrorReply, uartChecksum, uartReplyChecksum, type UartErrorRecord } from './uart-error-record';

type SerialPortLike = {
  open(options:{baudRate:number;dataBits:number;stopBits:number;parity:string}):Promise<void>;
  close():Promise<void>;
  readable:ReadableStream<Uint8Array>|null;
  writable:WritableStream<Uint8Array>|null;
};
type SerialNavigator = Navigator & {serial?:{requestPort():Promise<SerialPortLike>}};
export type UartLine = {time:string;direction:'RX'|'TX'|'SYSTEM';text:string};

export class UartSession {
  private port:SerialPortLike|null=null;
  private reader:ReadableStreamDefaultReader<Uint8Array>|null=null;
  private pending='';
  private listeners=new Set<(line:UartLine)=>void>();
  private lines:UartLine[]=[];
  private active=false;
  private replyWaiter:((line:string)=>void)|null=null;
  static supported(){return !!(navigator as SerialNavigator).serial;}
  static companionSupported(){return CompanionSerialPort.supported();}
  static companionPorts():Promise<CompanionPort[]>{return CompanionSerialPort.list();}
  subscribe(listener:(line:UartLine)=>void){this.listeners.add(listener);return()=>this.listeners.delete(listener);}
  private emit(direction:UartLine['direction'],text:string){const line={time:new Date().toISOString(),direction,text};this.lines.push(line);if(this.lines.length>2000)this.lines.shift();for(const listener of this.listeners)listener(line);if(direction==='RX'&&/(?:^|\s)(?:OK|NG)(?:\s|:|$)/.test(text))this.replyWaiter?.(text);}
  async connect(){
    if(!UartSession.supported())throw new Error('WebSerial requires desktop Chrome or Edge on HTTPS or localhost.');
    this.port=await (navigator as SerialNavigator).serial!.requestPort();
    await this.port.open({baudRate:115200,dataBits:8,stopBits:1,parity:'none'});
    this.active=true;this.emit('SYSTEM','Serial port opened at 115200 8N1.');
    void this.readLoop();
  }
  async connectCompanion(portName:string){
    if(!portName)throw new Error('Choose a serial port first.');
    const port=new CompanionSerialPort(portName);
    await port.open({baudRate:115200,dataBits:8,stopBits:1,parity:'none'});
    this.port=port;this.active=true;this.emit('SYSTEM',`Companion serial port ${portName} opened at 115200 8N1.`);
    void this.readLoop();
  }
  private async readLoop(){
    const port=this.port;if(!port?.readable)return;
    this.reader=port.readable.getReader();const decoder=new TextDecoder();
    try{while(this.active){const {value,done}=await this.reader.read();if(done)break;if(!value)continue;this.pending+=decoder.decode(value,{stream:true});let index;while((index=this.pending.search(/[\r\n]/))>=0){const line=this.pending.slice(0,index);this.pending=this.pending.slice(index+1);if(line.trim())this.emit('RX',line);}}}
    catch(error){if(this.active)this.emit('SYSTEM',`Read failed: ${error instanceof Error?error.message:String(error)}`);}
    finally{this.reader?.releaseLock();this.reader=null;this.active=false;this.emit('SYSTEM','Serial reader stopped.');}
  }
  async send(command:string,confirmedStateChange=false){
    if(!this.port?.writable||!this.active)throw new Error('Connect UART first.');
    const text=command.trim();if(!text||/[\r\n]/.test(text))throw new Error('Enter one UART command per line.');
    const readOnly=/^errlog\s+[0-9a-f]{1,2}$/i.test(text)||/^(?:help|version|status)$/i.test(text);
    if(!readOnly&&!confirmedStateChange)throw new Error('This command may change console state. Confirm it separately.');
    const framed=`${text}:${uartChecksum(text)}`;
    const writer=this.port.writable.getWriter();try{await writer.write(new TextEncoder().encode(framed+'\n\r'));this.emit('TX',framed);}finally{writer.releaseLock();}
  }
  private async readErrorSlot(index:number){
    const verbose:string[]=[];
    const unsubscribe=this.subscribe(({direction,text})=>{
      if(direction==='RX' && this.replyWaiter && verbose.length<2 && isVerboseRecord(text))verbose.push(text);
    });
    // RX can arrive while the stream writer is still locked by send().
    const response=new Promise<string>(resolve=>{
      this.replyWaiter=value=>{this.replyWaiter=null;resolve(value);};
    });
    let timer:ReturnType<typeof setTimeout> | undefined;
    const timeout=new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new Error(`UART timed out at read index ${index}.`)),2500);
    });
    try{
      const sent=this.send(`errlog ${index.toString(16).toUpperCase()}`);
      const [line]=await Promise.race([Promise.all([response,sent]),timeout]);
      return {line,verbose};
    }finally{
      unsubscribe();
      clearTimeout(timer);
      this.replyWaiter=null;
    }
  }
  async readErrorLog(onProgress?:(count:number,record:UartErrorRecord)=>void):Promise<UartErrorRecord[]>{
    const records:UartErrorRecord[]=[];
    for(let i=0;i<64;i++){
      if(!this.active)break;
      const {line,verbose}=await this.readErrorSlot(i);
      const reply=parseUartErrorReply(line);
      if(!reply){
        const checksum=uartReplyChecksum(line);
        const reason=checksum.valid===false?checksum.message:indexedFailureHint(checksum.text) ?? 'Unexpected errlog reply.';
        throw new Error(`Read index ${i}. ${reason} Check the terminal for the raw response.`);
      }
      const verboseWarning=verboseRecordWarning(i,verbose,line);
      if(verboseWarning)this.emit('SYSTEM',`Read index ${i}. ${verboseWarning} Check the terminal for both rows.`);
      if(reply.code==='FFFFFFFF')break;
      const record={slot:i,raw:line,...reply,...(verboseWarning?{verboseWarning}:{})};
      records.push(record);onProgress?.(i+1,record);
    }
    return records;
  }
  exportText(){return this.lines.map(line=>`${line.time} ${line.direction} ${line.text}`).join('\n')+'\n';}
  async disconnect(){this.active=false;try{await this.reader?.cancel();}catch{}try{await this.port?.close();}finally{this.port=null;this.emit('SYSTEM','Disconnected.');}}
}
