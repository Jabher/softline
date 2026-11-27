"""Bounded local document conversion. Never execute embedded scripts or macros."""
import sys, json, pathlib, zipfile, io, subprocess, tempfile, re, posixpath, shutil
import xml.etree.ElementTree as ET
MAX = 40 * 1024 * 1024
budget = [MAX, 0]
segments, issues = [], []

def xml(data):
    upper = data.replace(b'\x00', b'').upper()
    if b'<!DOCTYPE' in upper or b'<!ENTITY' in upper:
        raise ValueError('XML entities are forbidden')
    return ET.fromstring(data)

def read_zip_entry(z, name_or_info):
    info = name_or_info if isinstance(name_or_info, zipfile.ZipInfo) else z.getinfo(name_or_info)
    if info.flag_bits & 1:
        raise ValueError('encrypted archive entry')
    chunks = []
    read_bytes = 0
    with z.open(info) as fp:
        while True:
            chunk = fp.read(65536)
            if not chunk:
                break
            read_bytes += len(chunk)
            budget[0] -= len(chunk)
            if read_bytes > MAX or budget[0] < 0:
                raise ValueError('archive size limit exceeded')
            chunks.append(chunk)
    return b''.join(chunks)

def emit(text, location):
    text = text.strip()
    if text:
        segments.append({'location': location, 'text': text})

def run(args):
    return subprocess.run(args, capture_output=True, timeout=40, check=True).stdout.decode('utf-8')

def convert(data, name, depth=0):
    ext = pathlib.Path(name).suffix.lower()
    if depth > 2:
        raise ValueError('archive depth limit')
    if len(data) > MAX:
        raise ValueError('file size limit')
    if ext in ('.zip', '.docx', '.xlsx', '.odt'):
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            entries = z.infolist()
            size = sum(e.file_size for e in entries)
            if len(entries) > 2000 or size > budget[0] or any(e.file_size > MAX or e.flag_bits & 1 for e in entries):
                raise ValueError('archive size, encryption or entry limit')
            if ext == '.zip':
                for e in entries:
                    if e.is_dir(): continue
                    budget[1] += 1
                    if budget[1] > 100: raise ValueError('archive document limit')
                    try: convert(read_zip_entry(z, e), name + '/' + e.filename, depth + 1)
                    except Exception as error: issues.append({'location': name + '/' + e.filename, 'status': 'failed', 'message': str(error)[:300]})
            elif ext == '.docx':
                root = xml(read_zip_entry(z, 'word/document.xml'))
                ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
                lines = []
                for child in root.find('w:body', ns):
                    if child.tag.endswith('}tbl'):
                        for row in child.findall('w:tr', ns):
                            lines.append(' | '.join(''.join(t.text or '' for t in cell.findall('.//w:t', ns)) for cell in row.findall('w:tc', ns)))
                    else:
                        lines.append(''.join(t.text or '' for t in child.findall('.//w:t', ns)))
                for part in z.namelist():
                    if re.match(r'word/(header\d+|footer\d+|footnotes|endnotes)\.xml$', part):
                        lines.extend(''.join(t.text or '' for t in paragraph.findall('.//w:t', ns)) for paragraph in xml(read_zip_entry(z, part)).findall('.//w:p', ns))
                if any(part.startswith('word/media/') for part in z.namelist()):
                    issues.append({'location': name, 'status': 'needs-ocr', 'message': 'Embedded images not read; may contain conditions or decorative graphics'})
                emit('\n'.join(lines), name)
            elif ext == '.odt':
                root = xml(read_zip_entry(z, 'content.xml'))
                emit('\n'.join(''.join(e.itertext()) for e in root.iter() if e.tag.endswith('}p')), name)
            else:
                ns = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
                strings = []
                if 'xl/sharedStrings.xml' in z.namelist():
                    strings = [''.join(e.itertext()) for e in xml(read_zip_entry(z, 'xl/sharedStrings.xml'))]
                wb = xml(read_zip_entry(z, 'xl/workbook.xml'))
                rels = {e.attrib['Id']: e.attrib['Target'] for e in xml(read_zip_entry(z, 'xl/_rels/workbook.xml.rels'))}
                for sheet in wb.findall('s:sheets/s:sheet', ns):
                    target = rels[sheet.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']]
                    path = target.lstrip('/') if target.startswith('/') else posixpath.normpath(posixpath.join('xl', target))
                    rows = []
                    for row in xml(read_zip_entry(z, path)).findall('.//s:row', ns):
                        cells = []
                        for c in row.findall('s:c', ns):
                            v = c.find('s:v', ns)
                            val = v.text if v is not None else ''.join(c.find('s:is', ns).itertext()) if c.find('s:is', ns) is not None else ''
                            if c.attrib.get('t') == 's' and val: val = strings[int(val)]
                            if c.find('s:f', ns) is not None and v is None:
                                issues.append({'location': name, 'status': 'partial', 'message': 'Formula has no cached value'})
                            cells.append(c.attrib.get('r', '') + ': ' + (val or ''))
                        rows.append(' | '.join(cells))
                    emit('\n'.join(rows), name + ' / лист ' + sheet.attrib['name'])
    elif ext in ('.xls', '.ods', '.xlsb'):
        from python_calamine import CalamineWorkbook
        book = CalamineWorkbook.from_filelike(io.BytesIO(data))
        for sheet in book.sheet_names:
            emit('\n'.join(' | '.join(str(cell) for cell in row) for row in book.get_sheet_by_name(sheet).to_python()), name + ' / лист ' + sheet)
    elif ext in ('.pdf', '.doc', '.rtf'):
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / ('input' + ext)
            path.write_bytes(data)
            if ext == '.pdf':
                text = run(['pdftotext', '-layout', str(path), '-'])
                pages = text.split('\f')
                if not pages[-1].strip(): pages.pop()
                for i, page in enumerate(pages):
                    location = name + ' / страница ' + str(i + 1)
                    if len(re.sub(r'\s', '', page)) < 20:
                        issues.append({'location': location, 'status': 'needs-ocr', 'message': 'Insufficient text layer; blank page or scan requires inspection'})
                    emit(page, location)
            else:
                if shutil.which('textutil'):
                    emit(run(['textutil', '-convert', 'txt', '-stdout', str(path)]), name)
                else:
                    soffice = shutil.which('soffice') or shutil.which('libreoffice')
                    if soffice:
                        run([soffice, '--headless', '--convert-to', 'txt:Text', '--outdir', folder, str(path)])
                        txt_path = pathlib.Path(folder) / 'input.txt'
                        if txt_path.exists():
                            emit(txt_path.read_text(encoding='utf-8', errors='replace'), name)
                        else:
                            issues.append({'location': name, 'status': 'failed', 'message': 'LibreOffice did not produce text output'})
                    else:
                        issues.append({'location': name, 'status': 'unsupported', 'message': 'No converter installed for DOC/RTF (requires textutil or LibreOffice)'})
    elif ext in ('.txt', '.csv', '.md'):
        try: text = data.decode('utf-8-sig')
        except UnicodeDecodeError: text = data.decode('cp1251')
        emit(text, name)
    else:
        issues.append({'location': name, 'status': 'needs-ocr' if ext in ('.png', '.jpg', '.jpeg', '.tif', '.tiff') else 'unsupported', 'message': 'No text converter configured'})

try:
    convert(pathlib.Path(sys.argv[1]).read_bytes(), sys.argv[2])
except Exception as error:
    issues.append({'location': sys.argv[2], 'status': 'failed', 'message': str(error)[:300]})
print(json.dumps({'segments': segments, 'issues': issues}, ensure_ascii=False))
