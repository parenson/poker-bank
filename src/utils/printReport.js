/**
 * printReport.js
 * Builds a real PDF file from a report's HTML (h1, p.subtitle, and .section
 * blocks with an optional .section-title, p and table) and hands the file to
 * the phone's share sheet so it can be sent as an attachment. Where sharing
 * files isn't supported (e.g. most desktop browsers) the PDF is downloaded.
 *
 * Kept synchronous up to navigator.share() so the tap still counts as the user
 * gesture the share sheet requires.
 */
import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'

const MARGIN = 40
const WIN = [26, 122, 58]
const LOSS = [192, 57, 43]
const EVEN = [122, 96, 32]

// jsPDF's built-in fonts only cover Latin-1/Windows-1252: swap the characters
// we use that fall outside it and drop anything else (e.g. emoji).
function clean(text) {
  return (text || '')
    .replace(/−/g, '-')
    .replace(/ /g, ' ')
    .replace(/[^\x00-\xFF–—‘’“”•…]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function cellStyles(el) {
  const c = el.classList
  const styles = {}
  if (c.contains('right')) styles.halign = 'right'
  if (c.contains('win')) { styles.textColor = WIN; styles.fontStyle = 'bold' }
  if (c.contains('loss')) { styles.textColor = LOSS; styles.fontStyle = 'bold' }
  if (c.contains('even')) styles.textColor = EVEN
  if (el.parentElement?.classList.contains('total-row')) {
    styles.fontStyle = 'bold'
    styles.fillColor = [244, 244, 244]
  }
  return styles
}

function tableToRows(table) {
  const toRow = tr => [...tr.children]
    .filter(cell => cell.tagName === 'TD' || cell.tagName === 'TH')
    .map(cell => ({ content: clean(cell.textContent), styles: cellStyles(cell) }))
  const head = [...table.querySelectorAll('thead tr')].map(toRow)
  const body = [...table.querySelectorAll('tr')]
    .filter(tr => tr.parentElement.tagName !== 'THEAD')
    .map(toRow)
  return { head, body }
}

export function buildPdf(reportHtml) {
  // DOMParser gives an inert document: nothing in the HTML runs or loads.
  const parsed = new DOMParser().parseFromString(`<body>${reportHtml}</body>`, 'text/html')
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const textWidth = pageWidth - MARGIN * 2
  let y = MARGIN

  const ensureRoom = (needed) => {
    if (y + needed > pageHeight - MARGIN) {
      doc.addPage()
      y = MARGIN
    }
  }

  const writeText = (text, { size, bold = false, color = [17, 17, 17], gap = 6 }) => {
    const t = clean(text)
    if (!t) return
    doc.setFont('helvetica', bold ? 'bold' : 'normal')
    doc.setFontSize(size)
    doc.setTextColor(...color)
    const lines = doc.splitTextToSize(t, textWidth)
    const lineHeight = size * 1.25
    ensureRoom(lines.length * lineHeight)
    doc.text(lines, MARGIN, y + size)
    y += lines.length * lineHeight + gap
  }

  const writeTable = (table) => {
    const { head, body } = tableToRows(table)
    if (head.length === 0 && body.length === 0) return
    autoTable(doc, {
      head, body,
      startY: y,
      margin: { left: MARGIN, right: MARGIN, top: MARGIN, bottom: MARGIN },
      theme: 'plain',
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 4, textColor: [17, 17, 17] },
      headStyles: { fontStyle: 'bold', textColor: [85, 85, 85], fontSize: 8, lineWidth: { bottom: 0.75 }, lineColor: [200, 200, 200] },
      bodyStyles: { lineWidth: { bottom: 0.25 }, lineColor: [230, 230, 230] },
      showHead: 'everyPage',
    })
    y = doc.lastAutoTable.finalY + 16
  }

  for (const el of parsed.body.children) {
    if (el.tagName === 'H1') {
      writeText(el.textContent, { size: 17, bold: true, gap: 2 })
    } else if (el.classList.contains('subtitle')) {
      writeText(el.textContent, { size: 10, color: [102, 102, 102], gap: 14 })
    } else if (el.classList.contains('section')) {
      for (const child of el.children) {
        if (child.classList.contains('section-title')) {
          ensureRoom(70) // keep a heading with the start of its table
          writeText(child.textContent, { size: 11, bold: true, color: [68, 68, 68], gap: 3 })
          doc.setDrawColor(210, 210, 210)
          doc.setLineWidth(0.75)
          doc.line(MARGIN, y, pageWidth - MARGIN, y)
          y += 6
        } else if (child.tagName === 'P') {
          writeText(child.textContent, { size: 9, color: [102, 102, 102], gap: 6 })
        } else if (child.tagName === 'TABLE') {
          writeTable(child)
        }
      }
    } else if (el.tagName === 'TABLE') {
      writeTable(el)
    } else if (el.tagName === 'P') {
      writeText(el.textContent, { size: 9, color: [102, 102, 102] })
    }
  }

  return doc.output('blob')
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export function printReport(title, reportHtml, filename) {
  const baseName = (filename || title).replace(/[^a-zA-Z0-9_\-\s]/g, '').trim() || 'Report'
  const fileName = `${baseName}.pdf`

  let blob
  try {
    blob = buildPdf(reportHtml)
  } catch (e) {
    console.error('[PokerBank] PDF generation failed:', e)
    alert('Sorry — the PDF could not be created.')
    return
  }

  const file = new File([blob], fileName, { type: 'application/pdf' })
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: baseName }).catch(e => {
      if (e?.name === 'AbortError') return // user closed the share sheet
      console.warn('[PokerBank] Share failed, downloading instead:', e)
      downloadBlob(blob, fileName)
    })
  } else {
    downloadBlob(blob, fileName)
  }
}
