import { CategoryMembers as M } from '../js/depot/members.js';
const t=(d,n)=>({key:n,description:d,name:n,counterparty:n,amount:-1});
const m=M.matcher('obi, farbe weiß, -tankstelle');
const ok=[m(t('Einkauf','OBI Markt'))===true, m(t('Wandfarbe weiß','Maler'))===true, m(t('Farbe rot','Maler'))===false, m(t('OBI','Tankstelle OBI'))===false];
if(ok.includes(false)) throw new Error('Suchausdruck fehlerhaft '+ok);
const cfg={catMembers:{R:{tx:['a'],payees:['P'],terms:['baustoff']}}}, idx=M.index(cfg);
if(M.how(idx,'R',{key:'a',description:'',name:''},'X')!=='Einzelbuchung'||M.how(idx,'R',{key:'b',description:'',name:''},'P')!=='Empfänger/Absender'||M.how(idx,'R',{key:'c',description:'Baustoffe',name:''},'X')!=='Begriff'||M.how(idx,'R',{key:'d',description:'',name:''},'X')) throw new Error('Zuordnung fehlerhaft');
console.log('Kategorie-Zuordnung bestanden');
