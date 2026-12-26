cat > /tmp/smoke.js <<'JS'
const c=require('crypto'),B='http://localhost:3111';
const call=async(p,b,t,h={})=>{const r=await fetch(B+p,{method:b?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t,...h},body:b&&(typeof b=='string'?b:JSON.stringify(b))});return[r.status,await r.json()]};
(async()=>{const near={lat:10.96,lng:79.38};
const[,a]=await call('/api/eval/actors',{riders:1,restaurants:1,customers:1,near});
const[r]=a.riders,[s]=a.restaurants,[u]=a.customers;
await call(`/api/riders/${r.id}/location`,near,r.token);
const body={restaurant_id:s.id,items:[{price:100,qty:2}],location:near};
const[,o]=await call('/api/orders',body,u.token,{'Idempotency-Key':'k1'});
const[dup]=await call('/api/orders',body,u.token,{'Idempotency-Key':'k1'});
const raw=JSON.stringify({id:'e1',type:'payment.succeeded',data:{order_id:o.id,amount:200}}),t=Math.floor(Date.now()/1000);
const sig={'X-Signature':`t=${t},v1=${c.createHmac('sha256','whsec_aiopen_r2_test').update(t+'.'+raw).digest('hex')}`};
const[pay]=await call('/api/payments/webhook',raw,'',sig),[replay]=await call('/api/payments/webhook',raw,'',sig);
await call(`/api/orders/${o.id}/status`,{status:'READY'},s.token);
await new Promise(z=>setTimeout(z,1200));
const[,f]=await call(`/api/riders/${r.id}/offers`,null,r.token);
const[acc]=await call(`/api/riders/${r.id}/offers/${f.offers[0].offer_id}/accept`,{},r.token);
console.log({dup,pay,replay,acc});})();
JS
PORT=3111 ENABLE_EVAL_HOOKS=true WEBHOOK_SECRET=whsec_aiopen_r2_test node src/server.js & P=$!
sleep 1; node /tmp/smoke.js; kill $P
