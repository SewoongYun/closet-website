/**
 * 클로젯 서버 (Google Apps Script) — 방명록 + 포토부스 + 눈밭 방명록
 *
 * 지금 쓰고 있는 방명록 구글 시트 > 확장 프로그램 > Apps Script 에 이 파일 내용을 통째로 붙여 넣습니다.
 * 붙여 넣은 뒤 할 일 (주소는 바뀌지 않습니다):
 *   1) 함수 목록에서 setup 을 골라 한 번 실행 → 드라이브 권한 승인 (꼭 해야 사진이 저장됩니다)
 *   2) 배포 > 배포 관리 > 편집(연필) > 버전: 새 버전 > 배포
 *
 * - 방명록 시트: 예전과 똑같이 동작합니다. ("방명록" 탭)
 * - 포토부스: 네컷 사진은 내 구글 드라이브의 PHOTO_FOLDER 폴더에 저장되고,
 *   QR로 내려받을 수 있게 "링크가 있는 모든 사용자 보기"로 공유됩니다. 목록은 "포토부스" 탭.
 *   "숨김"을 체크하면 사이트 트리에서 내려갑니다. (최대 30초 뒤 반영)
 *   사이트에서 "이 사진 삭제"를 누르면: 사진 파일은 비공개로 바뀌어 드라이브 휴지통으로 가고(30일 안에 복구 가능), "숨김"이 체크됩니다.
 *   되살리려면: 드라이브 휴지통에서 복원 → 공유를 "링크가 있는 모든 사용자"로 → "숨김" 체크 해제
 * - 눈밭 방명록: "눈밭" 탭. 남기자마자 사이트에 보이고, "숨김"을 체크하면 사라집니다. (최대 30초 뒤)
 *   사이트에서 "이 흔적 삭제"를 누르면 여기의 "숨김"이 체크됩니다. (예전 방명록 글은 "방명록" 탭의 "공개" 체크가 풀립니다)
 *   글은 시트에 남아 있어서, 체크를 되돌리면 다시 보입니다.
 */

// ---------- 설정 ----------
// 글 방명록: true면 시트의 "공개" 칸을 체크해야 사이트에 표시
const REQUIRE_APPROVAL = true;

// 등록을 막을 표현. 띄어쓰기를 지운 뒤 비교합니다. 필요한 단어를 추가하세요.
const BLOCKED_WORDS = ['씨발', '시발', '병신', '좆', '지랄', '개새끼', '존나'];

const SHEET_NAME = '방명록';
const PHOTO_SHEET = '포토부스';
const SNOW_SHEET = '눈밭';
const PHOTO_FOLDER = '클로젯 포토부스';
// 사진이 저장되는 구글 드라이브 폴더 (내 드라이브 > 클로젯 포토부스)
// https://drive.google.com/drive/folders/1xu9_4EPjG7l7RzVZxVt56EajZS1jQALh
const PHOTO_FOLDER_ID = '1xu9_4EPjG7l7RzVZxVt56EajZS1jQALh';
const PHOTO_HEADER = ['찍은 시각', '프레임', '파일 ID', '파일 보기', '숨김'];
const SNOW_HEADER = ['남긴 시각', '이름', '메시지', '그림', '숨김'];

const MAX_NAME = 20;
const MAX_MESSAGE = 300;       // 글 방명록
const MAX_SNOW_MESSAGE = 120;  // 눈밭 방명록
const MAX_DRAWING = 30000;     // 눈밭 그림(붓질 좌표) 글자 수
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const MAX_LIST = 100;          // 글 방명록: 사이트에 보내는 최신 글 수
const MAX_EVENT_LIST = 300;    // 사진, 눈밭: 사이트에 보내는 최대 개수
const MAX_POSTS_PER_MINUTE = 30; // 사이트 전체 기준 분당 등록 한도
const CACHE_SECONDS = 30;      // 시트에서 공개/숨김을 바꾸면 최대 이 시간 뒤에 사이트에 반영

// ---------- 입구 ----------
function doGet(e) {
  const type = (e && e.parameter && e.parameter.type) || '';
  if (type === 'photos') return json_({ ok: true, photos: cached_('photos', readPhotos_) });
  if (type === 'snow') return json_({ ok: true, notes: cached_('snow', readSnow_) });
  return json_({ ok: true, notes: cached_('notes', readNotes_) });
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    // 사람에게 보이지 않는 칸이 채워져 있으면 스팸 봇으로 보고 저장하지 않는다
    if (body.website) return json_({ ok: true, pending: REQUIRE_APPROVAL });
    if (body.type === 'photo') return withLock_(function () { return savePhoto_(body); });
    if (body.type === 'photoDelete') return withLock_(function () { return deletePhoto_(body); });
    if (body.type === 'snow') return withLock_(function () { return saveSnow_(body); });
    if (body.type === 'snowDelete') return withLock_(function () { return deleteSnow_(body); });
    return postNote_(body);
  } catch (err) {
    console.error(err);
    // detail: 문제가 생겼을 때 원인을 확인하기 위한 내용 (사이트 화면에는 보이지 않는다)
    return json_({ ok: false, error: '등록하지 못했습니다. 잠시 후 다시 시도해 주세요.', detail: String(err && err.message || err) });
  }
}

// ---------- 글 방명록 (예전과 같음) ----------
function postNote_(body) {
  const name = String(body.name || '').trim().slice(0, MAX_NAME);
  const message = String(body.message || '').trim().slice(0, MAX_MESSAGE);
  if (!name || !message) return json_({ ok: false, error: '이름과 내용을 모두 적어 주세요.' });
  const problem = checkText_(name, message);
  if (problem) return json_({ ok: false, error: problem });
  return withLock_(function () {
    const sheet = getSheet_(SHEET_NAME, ['작성 시각', '이름', '메시지', '공개']);
    // 앞의 ' 는 입력값을 수식이나 날짜로 해석하지 않고 글자 그대로 저장하게 한다
    sheet.appendRow([new Date(), "'" + name, "'" + message, false]);
    sheet.getRange(sheet.getLastRow(), 4).insertCheckboxes().setValue(!REQUIRE_APPROVAL);
    CacheService.getScriptCache().remove('notes');
    return json_({ ok: true, pending: REQUIRE_APPROVAL });
  });
}

function readNotes_() {
  const sheet = getSheet_(SHEET_NAME, ['작성 시각', '이름', '메시지', '공개']);
  const rowCount = sheet.getLastRow() - 1;
  const notes = [];
  if (rowCount > 0) {
    const range = sheet.getRange(2, 1, rowCount, 4);
    const values = range.getValues();
    const texts = range.getDisplayValues();
    for (let i = rowCount - 1; i >= 0 && notes.length < MAX_LIST; i--) {
      if (values[i][3] !== true) continue;
      const at = values[i][0];
      notes.push({ name: texts[i][1], message: texts[i][2], at: at instanceof Date ? at.toISOString() : '' });
    }
  }
  return notes;
}

// ---------- 포토부스 ----------
function savePhoto_(body) {
  // 큰 글자열에는 정규식 대신 앞부분만 확인한다
  const image = String(body.image || '');
  const prefix = 'data:image/jpeg;base64,';
  if (image.indexOf(prefix) !== 0) return json_({ ok: false, error: '사진 형식이 올바르지 않아요.' });
  const bytes = Utilities.base64Decode(image.slice(prefix.length));
  if (bytes.length > MAX_PHOTO_BYTES) return json_({ ok: false, error: '사진이 너무 커요.' });

  const frame = body.frame === 'cleft' ? 'cleft' : 'closet';
  const stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd-HHmmss');
  const file = getFolder_().createFile(Utilities.newBlob(bytes, 'image/jpeg', 'CLOSET-' + stamp + '-' + frame + '.jpg'));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const sheet = getSheet_(PHOTO_SHEET, PHOTO_HEADER);
  sheet.appendRow([new Date(), frame, file.getId(), file.getUrl(), false]);
  sheet.getRange(sheet.getLastRow(), 5).insertCheckboxes();
  CacheService.getScriptCache().remove('photos');
  return json_({ ok: true, photo: { id: file.getId(), frame: frame, at: new Date().toISOString() } });
}

function deletePhoto_(body) {
  const id = String(body.id || '');
  const sheet = getSheet_(PHOTO_SHEET, PHOTO_HEADER);
  const rows = sheet.getLastRow() - 1;
  const values = rows > 0 ? sheet.getRange(2, 1, rows, 5).getValues() : [];
  const index = values.findIndex(function (row) { return id && String(row[2]) === id; });
  if (index < 0) return json_({ ok: false, error: '사진을 찾을 수 없어요. 이미 삭제되었을 수 있어요.' });

  // 트리에서 먼저 내리고, 파일은 링크로도 못 보게 비공개로 바꾼 뒤 휴지통에 넣는다
  sheet.getRange(index + 2, 5).setValue(true);
  CacheService.getScriptCache().remove('photos');
  let trashed = true;
  try {
    const file = DriveApp.getFileById(id);
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.EDIT);
    file.setTrashed(true);
  } catch (err) {
    console.error(err);
    trashed = false;
  }
  return json_({ ok: true, trashed: trashed });
}

function readPhotos_() {
  const sheet = getSheet_(PHOTO_SHEET, PHOTO_HEADER);
  const rows = sheet.getLastRow() - 1;
  const photos = [];
  if (rows <= 0) return photos;
  const values = sheet.getRange(2, 1, rows, 5).getValues();
  for (let i = rows - 1; i >= 0 && photos.length < MAX_EVENT_LIST; i--) {
    if (values[i][4] === true || !values[i][2]) continue;
    const at = values[i][0];
    photos.push({ id: String(values[i][2]), frame: String(values[i][1]), at: at instanceof Date ? at.toISOString() : '' });
  }
  return photos;
}

function getFolder_() {
  if (PHOTO_FOLDER_ID) {
    try { return DriveApp.getFolderById(PHOTO_FOLDER_ID); } catch (err) { console.warn(err); }
  }
  // 위 폴더를 지웠거나 찾을 수 없으면 같은 이름의 폴더를 찾거나 새로 만든다
  const found = DriveApp.getFoldersByName(PHOTO_FOLDER);
  return found.hasNext() ? found.next() : DriveApp.createFolder(PHOTO_FOLDER);
}

// ---------- 눈밭 방명록 ----------
function saveSnow_(body) {
  const name = String(body.name || '').trim().slice(0, MAX_NAME);
  const message = String(body.message || '').trim().slice(0, MAX_SNOW_MESSAGE);
  const drawing = JSON.stringify(Array.isArray(body.drawing) ? body.drawing : []);
  if (!name) return json_({ ok: false, error: '이름 또는 닉네임을 적어 주세요.' });
  if (!message && drawing === '[]') return json_({ ok: false, error: '눈밭에 무언가를 남겨 주세요.' });
  if (drawing.length > MAX_DRAWING) return json_({ ok: false, error: '그림이 너무 복잡해요. 조금 줄여 주세요.' });
  const problem = checkText_(name, message);
  if (problem) return json_({ ok: false, error: problem });

  const sheet = getSheet_(SNOW_SHEET, SNOW_HEADER);
  sheet.appendRow([new Date(), "'" + name, "'" + message, "'" + drawing, false]);
  sheet.getRange(sheet.getLastRow(), 5).insertCheckboxes();
  CacheService.getScriptCache().remove('snow');
  return json_({ ok: true, pending: false });
}

// 눈밭에 보이는 흔적 하나를 내린다. old: 예전 글 방명록에서 온 글
// 사이트가 받은 시각·이름·메시지가 모두 같은 줄을 찾는다
function deleteSnow_(body) {
  const old = body.old === true;
  const sheet = old ? getSheet_(SHEET_NAME, ['작성 시각', '이름', '메시지', '공개']) : getSheet_(SNOW_SHEET, SNOW_HEADER);
  const column = old ? 4 : 5;
  const rows = sheet.getLastRow() - 1;
  if (rows > 0) {
    const range = sheet.getRange(2, 1, rows, column);
    const values = range.getValues();
    const texts = range.getDisplayValues();
    for (let i = rows - 1; i >= 0; i--) {
      const checked = values[i][column - 1] === true;
      if (checked !== old) continue; // 이미 내려간 줄
      const at = values[i][0] instanceof Date ? values[i][0].toISOString() : '';
      if (at !== String(body.at || '') || texts[i][1] !== String(body.name || '') || texts[i][2] !== String(body.message || '')) continue;
      sheet.getRange(i + 2, column).setValue(!old);
      CacheService.getScriptCache().remove(old ? 'notes' : 'snow');
      return json_({ ok: true });
    }
  }
  return json_({ ok: false, error: '흔적을 찾을 수 없어요. 이미 삭제되었을 수 있어요.' });
}

function readSnow_() {
  const sheet = getSheet_(SNOW_SHEET, SNOW_HEADER);
  const rows = sheet.getLastRow() - 1;
  const notes = [];
  if (rows <= 0) return notes;
  const range = sheet.getRange(2, 1, rows, 5);
  const values = range.getValues();
  const texts = range.getDisplayValues();
  // 오래된 것부터 보낸다. 사이트는 이 순서대로 눈밭 자리를 채운다.
  for (let i = Math.max(0, rows - MAX_EVENT_LIST); i < rows; i++) {
    if (values[i][4] === true) continue; // 숨김 체크
    let drawing = [];
    try { drawing = JSON.parse(texts[i][3] || '[]'); } catch (err) { drawing = []; }
    const at = values[i][0];
    notes.push({ name: texts[i][1], message: texts[i][2], drawing: drawing, at: at instanceof Date ? at.toISOString() : '' });
  }
  return notes;
}

// ---------- 공통 ----------
function checkText_(name, message) {
  if (/https?:\/\/|www\./i.test(name + ' ' + message)) return '링크는 남길 수 없어요.';
  const squeezed = (name + message).replace(/\s/g, '');
  if (BLOCKED_WORDS.some(function (word) { return squeezed.includes(word); })) return '등록할 수 없는 표현이 포함되어 있어요.';
  return '';
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (!withinRateLimit_()) return json_({ ok: false, error: '지금 사람이 많이 몰리고 있어요. 잠시 후 다시 시도해 주세요.' });
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function cached_(key, read) {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const list = read();
  try {
    cache.put(key, JSON.stringify(list), CACHE_SECONDS);
  } catch (err) {
    console.warn(err); // 캐시는 100KB 제한이 있다. 실패해도 응답은 정상
  }
  return list;
}

function getSheet_(name, header) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(name);
  if (!sheet) {
    sheet = book.insertSheet(name);
    sheet.appendRow(header);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, header.length).setFontWeight('bold');
  }
  return sheet;
}

function withinRateLimit_() {
  const cache = CacheService.getScriptCache();
  const used = Number(cache.get('posts') || 0);
  if (used >= MAX_POSTS_PER_MINUTE) return false;
  cache.put('posts', String(used + 1), 60);
  return true;
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

// 붙여 넣은 뒤 편집기에서 한 번 실행합니다: 드라이브 권한 승인 + 폴더·탭 만들기
function setup() {
  const folder = getFolder_();
  // 파일을 하나 만들었다가 휴지통에 넣는다: 드라이브에 사진을 저장하는 권한까지 여기서 승인받기 위해
  folder.createFile('권한 확인.txt', 'ok').setTrashed(true);
  console.log('사진 저장 폴더: ' + folder.getName() + ' (' + folder.getUrl() + ') — 저장 권한 확인 완료');
  // 탭 제목 줄을 지금 코드에 맞춘다 (눈밭: 공개 → 숨김)
  getSheet_(PHOTO_SHEET, PHOTO_HEADER).getRange(1, 1, 1, PHOTO_HEADER.length).setValues([PHOTO_HEADER]);
  getSheet_(SNOW_SHEET, SNOW_HEADER).getRange(1, 1, 1, SNOW_HEADER.length).setValues([SNOW_HEADER]);
}
