"use strict";

function makeUpiQrSvg(value){
  var version=6,size=17+4*version,dataCodewords=136,eccPerBlock=18;
  var bytes=Array.from(new TextEncoder().encode(value)),bits=[];
  function appendBits(number,length){
    for(var i=length-1;i>=0;i--)bits.push((number>>>i)&1);
  }
  appendBits(4,4);
  appendBits(bytes.length,8);
  bytes.forEach(function(byte){appendBits(byte,8)});
  if(bits.length>dataCodewords*8)throw new Error("Payment details exceed the QR code capacity.");
  for(var term=0;term<Math.min(4,dataCodewords*8-bits.length);term++)bits.push(0);
  while(bits.length%8)bits.push(0);
  var data=[];
  for(var b=0;b<bits.length;b+=8){
    var byte=0;
    for(var k=0;k<8;k++)byte=(byte<<1)|bits[b+k];
    data.push(byte);
  }
  for(var pad=0;data.length<dataCodewords;pad++)data.push(pad%2===0?0xec:0x11);

  function multiply(a,b){
    var result=0;
    while(b){
      if(b&1)result^=a;
      a<<=1;
      if(a&0x100)a^=0x11d;
      b>>=1;
    }
    return result;
  }
  function remainder(block){
    var generator=[1];
    for(var root=0;root<eccPerBlock;root++){
      var rootValue=1;
      for(var power=0;power<root;power++)rootValue=multiply(rootValue,2);
      var next=new Array(generator.length+1).fill(0);
      for(var coefficient=0;coefficient<generator.length;coefficient++){
        next[coefficient]^=generator[coefficient];
        next[coefficient+1]^=multiply(generator[coefficient],rootValue);
      }
      generator=next;
    }
    var message=block.concat(new Array(eccPerBlock).fill(0));
    for(var offset=0;offset<block.length;offset++){
      var factor=message[offset];
      if(factor!==0){
        for(var item=0;item<generator.length;item++)message[offset+item]^=multiply(generator[item],factor);
      }
    }
    return message.slice(block.length);
  }

  var blocks=[data.slice(0,68),data.slice(68,136)];
  var ecc=blocks.map(remainder),codewords=[];
  for(var row=0;row<68;row++)for(var blockIndex=0;blockIndex<blocks.length;blockIndex++)codewords.push(blocks[blockIndex][row]);
  for(var eccIndex=0;eccIndex<eccPerBlock;eccIndex++)for(var eccBlock=0;eccBlock<ecc.length;eccBlock++)codewords.push(ecc[eccBlock][eccIndex]);

  var modules=Array.from({length:size},function(){return new Array(size).fill(false)});
  var functions=Array.from({length:size},function(){return new Array(size).fill(false)});
  function setFunction(x,y,dark){
    if(x>=0&&x<size&&y>=0&&y<size){
      modules[y][x]=dark;
      functions[y][x]=true;
    }
  }
  function finder(left,top){
    for(var dy=-1;dy<=7;dy++)for(var dx=-1;dx<=7;dx++){
      var x=left+dx,y=top+dy;
      var inside=dx>=0&&dx<=6&&dy>=0&&dy<=6;
      var dark=inside&&(dx===0||dx===6||dy===0||dy===6||(dx>=2&&dx<=4&&dy>=2&&dy<=4));
      setFunction(x,y,dark);
    }
  }
  finder(0,0);
  finder(size-7,0);
  finder(0,size-7);
  for(var timing=8;timing<size-8;timing++){
    setFunction(6,timing,timing%2===0);
    setFunction(timing,6,timing%2===0);
  }
  for(var alignY=-2;alignY<=2;alignY++)for(var alignX=-2;alignX<=2;alignX++){
    setFunction(34+alignX,34+alignY,Math.max(Math.abs(alignX),Math.abs(alignY))!==1);
  }
  setFunction(8,size-8,true);

  function formatBits(mask){
    var valueBits=(1<<3)|mask;
    var remainderBits=valueBits<<10;
    for(var bit=14;bit>=10;bit--)if((remainderBits>>>bit)&1)remainderBits^=0x537<<(bit-10);
    return ((valueBits<<10)|remainderBits)^0x5412;
  }
  function drawFormat(target,mask){
    var format=formatBits(mask);
    function bit(index){return ((format>>>index)&1)!==0}
    for(var first=0;first<=5;first++)setFormat(8,first,bit(first));
    setFormat(8,7,bit(6));
    setFormat(8,8,bit(7));
    setFormat(7,8,bit(8));
    for(var horizontal=9;horizontal<15;horizontal++)setFormat(14-horizontal,8,bit(horizontal));
    for(var right=0;right<8;right++)setFormat(size-1-right,8,bit(right));
    for(var bottom=8;bottom<15;bottom++)setFormat(8,size-15+bottom,bit(bottom));
    setFormat(8,size-8,true);
    function setFormat(x,y,dark){
      target[y][x]=dark;
      functions[y][x]=true;
    }
  }
  drawFormat(modules,0);

  var dataBits=[];
  codewords.forEach(function(word){appendCodeword(word)});
  function appendCodeword(word){for(var bit=7;bit>=0;bit--)dataBits.push((word>>>bit)&1)}
  function maskBit(mask,x,y){
    switch(mask){
      case 0:return (x+y)%2===0;
      case 1:return y%2===0;
      case 2:return x%3===0;
      case 3:return (x+y)%3===0;
      case 4:return (Math.floor(y/2)+Math.floor(x/3))%2===0;
      case 5:return (x*y)%2+(x*y)%3===0;
      case 6:return ((x*y)%2+(x*y)%3)%2===0;
      default:return ((x+y)%2+(x*y)%3)%2===0;
    }
  }
  var upward=true,dataIndex=0;
  for(var right=size-1;right>=1;right-=2){
    if(right===6)right=5;
    for(var vertical=0;vertical<size;vertical++){
      var y=upward?size-1-vertical:vertical;
      for(var side=0;side<2;side++){
        var x=right-side;
        if(!functions[y][x]){
          modules[y][x]=dataIndex<dataBits.length?dataBits[dataIndex]===1:false;
          dataIndex++;
        }
      }
    }
    upward=!upward;
  }

  function penalty(matrix){
    var score=0,lines=[];
    for(var line=0;line<size;line++){
      var row="",column="";
      for(var cell=0;cell<size;cell++){
        row+=matrix[line][cell]?"1":"0";
        column+=matrix[cell][line]?"1":"0";
      }
      lines.push(row,column);
    }
    lines.forEach(function(line){
      var runColor=line[0],runLength=1;
      for(var position=1;position<line.length;position++){
        if(line[position]===runColor)runLength++;
        else{
          if(runLength>=5)score+=3+runLength-5;
          runColor=line[position];runLength=1;
        }
      }
      if(runLength>=5)score+=3+runLength-5;
      for(var start=0;start<=line.length-11;start++){
        var pattern=line.slice(start,start+11);
        if(pattern==="10111010000"||pattern==="00001011101")score+=40;
      }
    });
    for(var py=0;py<size-1;py++)for(var px=0;px<size-1;px++){
      var color=matrix[py][px];
      if(matrix[py][px+1]===color&&matrix[py+1][px]===color&&matrix[py+1][px+1]===color)score+=3;
    }
    var darkCount=0;
    matrix.forEach(function(row){row.forEach(function(value){if(value)darkCount++})});
    score+=Math.floor(Math.abs(darkCount*100/(size*size)-50)/5)*10;
    return score;
  }

  var best=null,bestScore=Infinity;
  for(var mask=0;mask<8;mask++){
    var candidate=modules.map(function(row){return row.slice()});
    drawFormat(candidate,mask);
    for(var my=0;my<size;my++)for(var mx=0;mx<size;mx++){
      if(!functions[my][mx]&&maskBit(mask,mx,my))candidate[my][mx]=!candidate[my][mx];
    }
    var score=penalty(candidate);
    if(score<bestScore){bestScore=score;best=candidate}
  }

  var path=[];
  for(var outY=0;outY<size;outY++)for(var outX=0;outX<size;outX++){
    if(best[outY][outX])path.push("M"+(outX+4)+" "+(outY+4)+"h1v1h-1z");
  }
  var dimension=size+8;
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+dimension+' '+dimension+'" role="img" aria-label="UPI payment QR code" shape-rendering="crispEdges"><rect width="'+dimension+'" height="'+dimension+'" fill="#fff"/><path d="'+path.join("")+'" fill="#171717"/></svg>';
}
