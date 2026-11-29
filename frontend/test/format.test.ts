/**
 * Kiểm thử đơn vị các hàm định dạng hiển thị của giao diện (src/lib/format.ts).
 * Chạy trực tiếp bằng Node 22+ (tự bỏ kiểu TypeScript), không cần thư viện kiểm thử riêng.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatCurrency, formatDate, formatDateTime } from '../src/lib/format.ts'

// Intl dùng khoảng trắng không ngắt (U+00A0) giữa số và ký hiệu tiền tệ
const normalize = (s: string) => s.replace(/\s/g, ' ')

test('formatCurrency: định dạng VND, phân tách hàng nghìn bằng dấu chấm, không có phần lẻ', () => {
  assert.equal(normalize(formatCurrency(5000000)), '5.000.000 ₫')
  assert.equal(normalize(formatCurrency(800000.4)), '800.000 ₫')
  assert.equal(normalize(formatCurrency(0)), '0 ₫')
})

test('formatDate: chuỗi YYYY-MM-DD hiển thị đúng ngày, không bị lệch múi giờ', () => {
  assert.equal(formatDate('2004-02-29'), '29/02/2004')
  assert.equal(formatDate('2026-01-01'), '01/01/2026')
})

test('formatDate: nhận cả đối tượng Date', () => {
  assert.equal(formatDate(new Date(2026, 10, 30)), '30/11/2026')
})

test('formatDateTime: có giờ phút và ngày tháng năm', () => {
  const text = formatDateTime(new Date(2026, 9, 20, 8, 30))
  assert.match(text, /08:30/)
  assert.match(text, /20\/10\/2026/)
})
