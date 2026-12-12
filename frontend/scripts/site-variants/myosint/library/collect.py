"""Rebuild the data for MyOSINT's 2024 and 2025 IC3 comparison from public tables.
Python 3.9+, requests and beautifulsoup4. Run in a temporary directory.
"""
import json, re, time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from bs4 import BeautifulSoup
import requests

def fetch(year, state_id):
    src = f'https://www.ic3.gov/AnnualReport/Reports/{year}State/?s={state_id}'
    local = Path(f'{year}-{state_id}.html')
    for i in range(3):
        if local.exists():
            break
        try:
            response = requests.get(src, timeout=22)
            response.raise_for_status()
            assert 'Crime Type by Victim Count' in response.text
            local.write_bytes(response.content)
            time.sleep(.45)
        except Exception as e:
            print(src, str(e)[:160], flush=True)
            time.sleep(1+i)
    return BeautifulSoup(local.read_bytes(), 'html.parser')

def extract(table, label):
    assert label in table.get_text(' ', strip=True)
    data = {}
    for tr in table.select('tr'):
        cells = [td.get_text(' ', strip=True) for td in tr.select('td')]
        if any('Descriptors' in x for x in cells):
            break
        for i in (0,2):
            if len(cells) > i+1 and cells[i] and re.fullmatch(r'\$?[\d,]+', cells[i+1]):
                assert cells[i] not in data
                data[cells[i]] = int(re.sub(r'[$,]', '', cells[i+1]))
    return data

def read(job):
    year, state_id, state = job
    doc = fetch(year, state_id)
    assert f'{year} {state} IC3 Annual Report' in doc.title.text, (job,doc.title.text)
    tables = doc.select('table.crimetype')
    counts = extract(tables[0], 'Crime Type by Victim Count')
    losses = extract(tables[1], 'Crime Type by Victim Loss')
    assert len(counts) >= 25 and counts.keys() == losses.keys(), (job, counts, losses)
    return {k:[counts[k],losses[k]] for k in sorted(counts)}

if __name__ == '__main__':
    states = {int(el['value']):el.text.strip() for el in fetch(2025,48).select('option[value]') if int(el['value']) not in (3,13,38,43,49,52)}
    assert len(states)==51
    jobs = [(y,i,s) for i,s in states.items() for y in (2024,2025)]
    data = {s:{'id':i} for i,s in states.items()}
    with ThreadPoolExecutor(max_workers=3) as pool:
        for (year, sid, state), row in zip(jobs, pool.map(read, jobs)):
            data[state][year] = row
            print(state,year,len(row),flush=True)
    Path('ic3.json').write_text(json.dumps(data,indent=2)+'\n',encoding='utf-8')
