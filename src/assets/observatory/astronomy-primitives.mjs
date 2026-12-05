// Project-owned primitives for constructors absent from the source's tree-shaken r180 bundle.
// The renderer, buffers, materials, Texture and Light base remain the original Three.js bytes.
// Geometry is generated parametrically; these adapters are not claimed as extracted source.
import * as THREE from './vendor/three.module.js';
const Light = Object.getPrototypeOf(THREE.DirectionalLight);
function geometry(type,positions,normals,uvs,indices,parameters){
  const g=new THREE.BufferGeometry();g.type=type;g.parameters=parameters;
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setIndex(indices);return g;
}
export function SphereGeometry(radius=1,widthSegments=32,heightSegments=16,phiStart=0,phiLength=Math.PI*2,thetaStart=0,thetaLength=Math.PI){
  const columns=Math.max(3,Math.floor(widthSegments)),rows=Math.max(2,Math.floor(heightSegments));
  const end=Math.min(Math.PI,thetaStart+thetaLength),positions=[],normals=[],uvs=[],indices=[],grid=[];
  for(let row=0;row<=rows;row++){
    const v=row/rows,theta=thetaStart+v*(end-thetaStart),line=[];
    for(let column=0;column<=columns;column++){
      const u=column/columns,phi=phiStart+u*phiLength;
      const x=-Math.cos(phi)*Math.sin(theta),y=Math.cos(theta),z=Math.sin(phi)*Math.sin(theta);
      line.push(positions.length/3);positions.push(radius*x,radius*y,radius*z);normals.push(x,y,z);uvs.push(u,1-v);
    }
    grid.push(line);
  }
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
    const a=grid[row][column+1],b=grid[row][column],c=grid[row+1][column],d=grid[row+1][column+1];
    if(row>0||thetaStart>0)indices.push(a,b,d);
    if(row<rows-1||end<Math.PI)indices.push(b,c,d);
  }
  return geometry('SphereGeometry',positions,normals,uvs,indices,{radius,widthSegments:columns,heightSegments:rows,phiStart,phiLength,thetaStart,thetaLength:end-thetaStart});
}
export function RingGeometry(innerRadius=.5,outerRadius=1,thetaSegments=32,phiSegments=1,thetaStart=0,thetaLength=Math.PI*2){
  const columns=Math.max(3,Math.floor(thetaSegments)),rows=Math.max(1,Math.floor(phiSegments));
  const positions=[],normals=[],uvs=[],indices=[];
  for(let row=0;row<=rows;row++){
    const radius=innerRadius+(outerRadius-innerRadius)*row/rows;
    for(let column=0;column<=columns;column++){
      const angle=thetaStart+thetaLength*column/columns,x=radius*Math.cos(angle),y=radius*Math.sin(angle);
      positions.push(x,y,0);normals.push(0,0,1);uvs.push(x/(outerRadius*2)+.5,y/(outerRadius*2)+.5);
    }
  }
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
    const a=row*(columns+1)+column,b=a+columns+1;indices.push(a,b,a+1,b,b+1,a+1);
  }
  return geometry('RingGeometry',positions,normals,uvs,indices,{innerRadius,outerRadius,thetaSegments:columns,phiSegments:rows,thetaStart,thetaLength});
}
export class AmbientLight extends Light{
  constructor(color=0xffffff,intensity=1){super(color,intensity);this.isAmbientLight=true;this.type='AmbientLight';}
}
export class PointLight extends Light{
  constructor(color=0xffffff,intensity=1,distance=0,decay=2){super(color,intensity);this.isPointLight=true;this.type='PointLight';this.distance=distance;this.decay=decay;}
  get power(){return this.intensity*4*Math.PI;}
  set power(value){this.intensity=value/(4*Math.PI);}
}
export class TextureLoader{
  load(url,onLoad,_onProgress,onError){
    const texture=new THREE.Texture(),image=new Image();image.decoding='async';
    image.onload=()=>{texture.image=image;texture.needsUpdate=true;onLoad?.(texture);};
    image.onerror=event=>onError?.(event);image.src=url;return texture;
  }
}
