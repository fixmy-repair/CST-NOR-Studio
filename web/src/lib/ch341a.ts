import { NOR_SIZE } from './nor';

export type Chip = { id:string; name:string; voltage:'3.3 V'|'1.8 V'; size:number };
const KNOWN:Record<string,Omit<Chip,'id'>>={
  EF4015:{name:'Winbond W25Q16JV',voltage:'3.3 V',size:NOR_SIZE},
  EF7015:{name:'Winbond W25Q16JV (EF70 variant)',voltage:'3.3 V',size:NOR_SIZE},
  EF6015:{name:'Winbond W25Q16FW',voltage:'1.8 V',size:NOR_SIZE},
  C22015:{name:'Macronix MX25L16',voltage:'3.3 V',size:NOR_SIZE},
  C22535:{name:'Macronix MX25U16',voltage:'1.8 V',size:NOR_SIZE},
  C84015:{name:'GigaDevice GD25Q16',voltage:'3.3 V',size:NOR_SIZE},
  C86015:{name:'GigaDevice GD25LQ16',voltage:'1.8 V',size:NOR_SIZE},
};
export function identifyChip(id:string):Chip|null{
  const normalized=id.toUpperCase(),known=KNOWN[normalized];
  return known?{id:normalized,...known}:null;
}
const reversed=Uint8Array.from({length:256},(_,value)=>{let out=0;for(let bit=0;bit<8;bit++)out=(out<<1)|((value>>bit)&1);return out;});
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
async function bounded<T>(promise:Promise<T>,ms=5000):Promise<T>{let timer:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([promise,new Promise<T>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Programmer timed out. Reconnect it and recheck the clip.')),ms);})]);}finally{if(timer)clearTimeout(timer);}}

export class Ch341aProgrammer {
  get identity(): { model: string; hardwareId: string | null } {
    const { vendorId, productId } = this.device;
    const hardwareId = Number.isInteger(vendorId) && Number.isInteger(productId)
      ? `${vendorId.toString(16).padStart(4, '0')}:${productId.toString(16).padStart(4, '0')}`.toUpperCase()
      : null;
    return { model: 'CH341A', hardwareId };
  }
  get canWrite(): boolean {
    return this.chip?.id === 'EF7015';
  }
  private device:USBDevice;
  private inputEndpoint=2;
  private outputEndpoint=2;
  private connected=false;
  chip:Chip|null=null;
  private constructor(device:USBDevice){this.device=device;}
  static supported(){return 'usb' in navigator;}
  static async connect():Promise<Ch341aProgrammer>{
    if(!this.supported())throw new Error('WebUSB requires desktop Chrome or Edge on HTTPS or localhost.');
    const device=await navigator.usb.requestDevice({filters:[{vendorId:0x1a86,productId:0x5512}]});
    const programmer=new Ch341aProgrammer(device);
    try{await programmer.open();return programmer;}
    catch(error){if(device.opened)try{await device.close();}catch{}throw error;}
  }
  private async open(){
    await this.device.open();
    if(!this.device.configuration)await this.device.selectConfiguration(1);
    await this.device.claimInterface(0);
    const endpoints=this.device.configuration?.interfaces[0]?.alternate.endpoints||[];
    for(const endpoint of endpoints)if(endpoint.type==='bulk'){
      if(endpoint.direction==='in')this.inputEndpoint=endpoint.endpointNumber;else this.outputEndpoint=endpoint.endpointNumber;
    }
    this.connected=true;
    await this.send(Uint8Array.of(0xaa,0x61,0x00));
    await this.send(Uint8Array.of(0xab,0xb7,0x7f,0x20));
    await this.redetectChip();
  }
  async redetectChip():Promise<Chip|null>{
    this.chip=null;
    const id=hex((await this.transaction(Uint8Array.of(0x9f,0,0,0))).subarray(1));
    this.chip=identifyChip(id);
    return this.chip;
  }
  async close(){if(!this.connected)return;try{await this.send(Uint8Array.of(0xab,0xb7,0x40,0x20));}catch{}try{await this.device.close();}catch{}finally{this.connected=false;}}
  private async send(data:Uint8Array){if(!this.connected)throw new Error('Programmer disconnected.');const result=await bounded(this.device.transferOut(this.outputEndpoint,data as BufferSource));if(result.status!=='ok')throw new Error(`WebUSB OUT failed: ${result.status}`);}
  private async select(active:boolean){await this.send(Uint8Array.of(0xab,active?0xb6:0xb7,0x20));}
  private async stream(data:Uint8Array):Promise<Uint8Array>{
    const response=new Uint8Array(data.length);
    for(let position=0;position<data.length;position+=31*24){
      const length=Math.min(31*24,data.length-position),packets=Math.ceil(length/31);
      const payload=new Uint8Array(length+packets);let cursor=0;
      for(let i=0;i<length;i+=31){payload[cursor++]=0xa8;for(let j=i;j<Math.min(i+31,length);j++)payload[cursor++]=reversed[data[position+j]];}
      const reads=Array.from({length:packets},()=>this.device.transferIn(this.inputEndpoint,32));
      await this.send(payload);
      const chunks=await bounded(Promise.all(reads));let received=0;
      for(const chunk of chunks){if(chunk.status!=='ok'||!chunk.data)throw new Error(`WebUSB IN failed: ${chunk.status}`);for(const value of new Uint8Array(chunk.data.buffer,chunk.data.byteOffset,chunk.data.byteLength))if(received<length)response[position+received++]=reversed[value];}
      while(received<length){const extra=await bounded(this.device.transferIn(this.inputEndpoint,32));if(extra.status!=='ok'||!extra.data)throw new Error('Incomplete CH341A reply.');for(const value of new Uint8Array(extra.data.buffer,extra.data.byteOffset,extra.data.byteLength))if(received<length)response[position+received++]=reversed[value];}
    }
    return response;
  }
  private async transaction(data:Uint8Array):Promise<Uint8Array>{await this.select(true);try{return await this.stream(data);}finally{await this.select(false);}}
  private address(address:number){return Uint8Array.of((address>>>16)&255,(address>>>8)&255,address&255);}
  private async status(){return (await this.transaction(Uint8Array.of(0x05,0)))[1];}
  private async ready(timeout:number){const start=performance.now();while((await this.status())&1){if(performance.now()-start>timeout)throw new Error('Flash chip remained busy.');await delay(4);}}
  private async enableWrite(){await this.transaction(Uint8Array.of(0x06));}
  async read(address:number,length:number):Promise<Uint8Array>{if(!this.chip||address<0||length<0||address+length>this.chip.size)throw new Error('Read outside identified chip.');const command=new Uint8Array(length+4);command[0]=0x03;command.set(this.address(address),1);return (await this.transaction(command)).subarray(4);}
  async readAll(progress?:(done:number,total:number)=>void):Promise<Uint8Array>{
    if(!this.chip)throw new Error('Chip not identified.');const image=new Uint8Array(this.chip.size);
    for(let address=0;address<image.length;address+=4096){image.set(await this.read(address,4096),address);progress?.(address+4096,image.length);}
    return image;
  }
  async readTwice(progress?:(pass:number,done:number,total:number)=>void):Promise<Uint8Array>{
    const first=await this.readAll((done,total)=>progress?.(1,done,total));
    const second=await this.readAll((done,total)=>progress?.(2,done,total));
    for(let i=0;i<first.length;i++)if(first[i]!==second[i])throw new Error(`Two reads differ at 0x${i.toString(16).toUpperCase()}; check the clip before writing.`);
    return first;
  }
  /** Requires a previously downloaded backup and a separately confirmed UI action. */
  async writeChanged(target:Uint8Array,preimage:Uint8Array,progress?:(done:number,total:number)=>void):Promise<number>{
    if(!this.canWrite)throw new Error('Writing requires an identified EF7015 chip.');
    if(!this.chip||target.length!==this.chip.size||preimage.length!==this.chip.size)throw new Error('Image size does not match identified chip.');
    const live=await this.readTwice();for(let i=0;i<live.length;i++)if(live[i]!==preimage[i])throw new Error(`Chip changed since backup at 0x${i.toString(16).toUpperCase()}. Read and back up again.`);
    const changed:number[]=[];
    for(let sector=0;sector<target.length;sector+=4096){for(let i=sector;i<sector+4096;i++)if(target[i]!==live[i]){changed.push(sector);break;}}
    if(!changed.length)return 0;
    if((await this.status())&0x3c)throw new Error('Flash status register shows protection bits; write cancelled.');
    let done=0;
    for(const sector of changed){
      await this.enableWrite();await this.transaction(Uint8Array.of(0x20,...this.address(sector)));await this.ready(6000);
      for(let page=sector;page<sector+4096;page+=256){const data=target.subarray(page,page+256);if(data.every(value=>value===0xff))continue;await this.enableWrite();const command=new Uint8Array(260);command[0]=0x02;command.set(this.address(page),1);command.set(data,4);await this.transaction(command);await this.ready(2000);}
      done++;progress?.(done,changed.length);
    }
    const verified=await this.readAll();for(let i=0;i<target.length;i++)if(verified[i]!==target[i])throw new Error(`Full-chip verification failed at 0x${i.toString(16).toUpperCase()}. Do not install the chip.`);
    return changed.length;
  }
}
