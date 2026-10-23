import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePartnershipBudget,formatPartnershipBudget,partnershipFieldError,safePartnershipURL,formatPartnershipBudgetInput} from '../src/lib/partnership-validation.mjs';
test('TL budgets accept Turkish grouping and decimals without accepting arbitrary prices',()=>{
 for(const [value,cents] of [['10000',1000000],['10.000',1000000],['10.000,50',1000050],['10000.50',1000050],['10.000 TL',1000000],['₺ 250,75',25075],['0,01',1],['99.999.999,99',9999999999]])assert.equal(parsePartnershipBudget(value),cents,value);
 for(const value of ['','0','-100','10 bin','100 EUR','1e4','Infinity','10,999','12.34.56','100000000'])assert(Number.isNaN(parsePartnershipBudget(value)),value);
 assert.equal(partnershipFieldError('budget',''),'');assert(partnershipFieldError('budget','ten thousand'));
 assert.equal(formatPartnershipBudget('10000'),'10.000 TL');assert.equal(formatPartnershipBudget('10.000,50'),'10.000,50 TL');
});
test('Typed application validation rejects non-HTTPS links, credentials and malformed emails',()=>{
 for(const value of ['javascript:alert(1)','http://example.test','https://user:pass@example.test','https://localhost/','https://127.0.0.1/']){assert.equal(safePartnershipURL(value),'');assert(partnershipFieldError('website',value));}
 assert.equal(partnershipFieldError('material_url',''),'');assert.equal(partnershipFieldError('website','https://example.test/page'),'');
 for(const value of ['abc','name@example','name\n@example.test','name@@example.test'])assert(partnershipFieldError('email',value));
 assert.equal(partnershipFieldError('email','person+brand@example.test'),'');
});

test('Budget typing regroups appended digits and preserves kuruş',()=>{
 for(const [raw,expected]of [['10000','10.000'],['10.0000','100.000'],['100.0000','1.000.000'],['10.000000000','10.000.000.000'],['10000,50','10.000,50'],['1.234,','1.234,'],['10 bin','10 bin'],['','']])assert.equal(formatPartnershipBudgetInput(raw),expected,raw);
 let typed='';for(const digit of '1000000')typed=formatPartnershipBudgetInput(typed+digit);assert.equal(typed,'1.000.000');
});
