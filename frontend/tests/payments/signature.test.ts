import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { verifyMercadopagoSignature } from '../../src/lib/server/mercadopago-signature'

const secret = 'test-secret'
const digest = crypto.createHmac('sha256', secret).update('id:123;request-id:req-1;ts:1700000000;').digest('hex')
assert.equal(verifyMercadopagoSignature('123', `ts=1700000000,v1=${digest}`, 'req-1', secret), true)
assert.equal(verifyMercadopagoSignature('124', `ts=1700000000,v1=${digest}`, 'req-1', secret), false)
assert.equal(verifyMercadopagoSignature('123', 'ts=1700000000,v1=abcd', 'req-1', secret), false)
assert.equal(verifyMercadopagoSignature('123', `ts=1700000000,v1=${digest}`, null, secret), false)
console.log('MercadoPago webhook signature tests passed')
