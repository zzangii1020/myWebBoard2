// express module 불러오기
const express = require('express');
const crypto = require('crypto');

// 라우터 생성
const router = express.Router();

// 로그인 확인
function requireLogin(req, res, next) {
    if (!req.session || !req.session.userid) {
        return res.redirect('/users/login');
    }
    next();
}

// 모든 게시판 경로에 세션 로그인 확인 적용
router.use(requireLogin);
router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.session.boardActionToken) {
        req.session.boardActionToken = crypto.randomBytes(32).toString('hex');
    }
    next();
});

// 검색 조건과 페이지 번호 처리
function getSearch(query) {
    const type = ['title', 'content', 'userid'].includes(query.type) ? query.type : 'title';
    const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
    return {type, q};
}
function getPage(value) {
    if (Array.isArray(value)) value = value.length === 1 ? value[0] : '';
    const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 0;
    return Number.isSafeInteger(n) ? n : 0;
}
function searchParams(search) {
    return new URLSearchParams(search.q ? {type: search.type, q: search.q} : {});
}
function listUrl(page, search) {
    const query = searchParams(search).toString();
    return '/board/list' + (page ? '/' + page : '') + (query ? '?' + query : '');
}
function detailQuery(page, search) {
    const query = searchParams(search);
    query.set('page', String(page));
    return '?' + query.toString();
}
function validId(value) {
    return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
}
function checkActionToken(req, res, next) {
    if (!req.session.boardActionToken || req.body?.actionToken !== req.session.boardActionToken) {
        return res.status(403).send('잘못된 요청입니다. 페이지를 새로고침해 주세요.');
    }
    next();
}

// 글 작성자 확인 (수정/삭제 GET, POST 공통)
async function requireOwner(req, res, next) {
    if (!/^\d+$/.test(req.params.idx)) {
        return res.status(400).send('잘못된 글번호입니다.');
    }
    try {
        const dbConn = require('../db/dbConnect');
        const [rows] = await dbConn.query('select * from board where idx = ?', [req.params.idx]);
        if (rows.length === 0) {
            return res.status(404).send('글이 존재하지 않습니다.');
        }
        if (rows[0].userid !== req.session.userid) {
            return res.status(403).send('글 작성자만 수정 또는 삭제할 수 있습니다.');
        }
        req.boardRow = rows[0];
        next();
    } catch (err) {
        console.error('글 작성자 확인 오류:', err);
        return res.status(500).send('글 작성자 확인 오류');
    }
}

// 라우팅 설정
router.route('/write')
    .get((req, res) => {
        res.render('write', {userid: req.session.userid});
    })
    .post(async (req, res) => {
        const userid = req.session.userid;
        const {title, content} = req.body;

        // 필수 입력값 확인
        if (!userid || !title || !content) {
            return res.status(400).send('필수값이 입력되지 않았습니다.');
        }

        // mysql 모듈 불러오기
        const dbConn = require('../db/dbConnect');

        

        // 글 등록
        try{
             let sql = "insert into board values(NULL, ?, ?, ?, 0, now(), '')";
             let [results] = await dbConn.query(sql, [userid, title, content]);
             console.log('글 등록 성공:', results);
             return res.redirect('/board/list');
        } catch(err) {
             console.error('쿼리 실행 오류:', err);
             return res.status(400).send('쿼리 실행 오류');
        }

    });


// 글 목록 및 검색
router.route('/list{/*page}')
.get(async (req, res)=>{
    const search = getSearch(req.query);
    const pageCount = 5;
    let page = getPage(req.params.page);
    // 허용된 열 이름만 사용하고 검색어는 파라미터로 전달
    const columns = {title: 'title', content: 'content', userid: 'userid'};
    const where = search.q ? " where " + columns[search.type] + " like ? escape '!'" : '';
    const params = search.q ? ['%' + search.q.replace(/[!%_]/g, ch => '!' + ch) + '%'] : [];
    const dbConn = require('../db/dbConnect');
    try {
        const [counts] = await dbConn.query('select count(*) as cnt from board' + where, params);
        const totalCount = Number(counts[0].cnt);
        const totalPage = Math.ceil(totalCount / pageCount);
        page = Math.min(page, Math.max(0, totalPage - 1));
        const [rows] = await dbConn.query(
            'select idx, userid, title, reg_date, hit from board' + where +
            ' order by idx desc limit ?, ?', [...params, page * pageCount, pageCount]);
        return res.render('list', {
            rows, page, totalPage, totalCount, search,
            prevUrl: page > 0 ? listUrl(page - 1, search) : '',
            nextUrl: page + 1 < totalPage ? listUrl(page + 1, search) : '',
            detailQuery: detailQuery(page, search),
            userid: req.session.userid, name: req.session.name,
            actionToken: req.session.boardActionToken
        });
    } catch (err) {
        console.error('게시판 목록 조회 오류:', err);
        return res.status(400).send('게시판 목록 조회 오류');
    }
});

// 글 보기 및 댓글 조회
router.route('/view/:idx')
.get(async (req, res)=>{
    const idx = req.params.idx;
    if (!validId(idx)) return res.status(400).send('잘못된 글번호입니다.');
    const page = getPage(req.query.page);
    const search = getSearch(req.query);
    const dbConn = require('../db/dbConnect');
    try {
        const sql = 'select * from board where idx = ?';
        let [rows] = await dbConn.query(sql, [idx]);
        if (!rows.length) return res.status(404).send('글이 존재하지 않습니다.');
        const isOwner = rows[0].userid === req.session.userid;
        if (!isOwner) {
            await dbConn.query('update board set hit = coalesce(hit, 0) + 1 where idx = ?', [idx]);
            [rows] = await dbConn.query(sql, [idx]);
            if (!rows.length) return res.status(404).send('글이 존재하지 않습니다.');
        }
        let comments = [];
        let commentError = false;
        try {
            [comments] = await dbConn.query(
                'select id, userid, content, reg_date from mywebboard2_comments where board_idx = ? order by id asc', [idx]);
        } catch (err) {
            console.error('댓글 조회 오류:', err.code || err.message);
            commentError = true;
        }
        return res.render('view', {
            row: rows[0], page, isOwner, comments, commentError,
            userid: req.session.userid, actionToken: req.session.boardActionToken,
            returnUrl: listUrl(page, search), detailQuery: detailQuery(page, search)
        });
    } catch (err) {
        console.error('글 조회 오류:', err);
        return res.status(400).send('글 조회 오류');
    }
});

// 댓글 등록 (작성자는 세션에서 확인)
router.post('/view/:idx/comments', checkActionToken, async (req, res)=>{
    const idx = req.params.idx;
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!validId(idx)) return res.status(400).send('잘못된 글번호입니다.');
    if (!content || content.length > 1000) {
        return res.status(400).send('댓글을 1~1000자로 입력해 주세요.');
    }
    try {
        const dbConn = require('../db/dbConnect');
        const [result] = await dbConn.query(
            'insert into mywebboard2_comments (board_idx, userid, content) select idx, ?, ? from board where idx = ?',
            [req.session.userid, content, idx]);
        if (!result.affectedRows) return res.status(404).send('글이 존재하지 않습니다.');
        return res.redirect(303, '/board/view/' + idx + detailQuery(getPage(req.query.page), getSearch(req.query)) + '#comments');
    } catch (err) {
        console.error('댓글 등록 오류:', err);
        return res.status(503).send('댓글 등록 오류: 댓글 테이블 및 DB 연결을 확인해 주세요.');
    }
});

// 댓글 삭제 (댓글 작성자만 가능)
router.post('/view/:idx/comments/:commentId/delete', checkActionToken, async (req, res)=>{
    const {idx, commentId} = req.params;
    if (!validId(idx) || !validId(commentId)) return res.status(400).send('잘못된 번호입니다.');
    try {
        const dbConn = require('../db/dbConnect');
        const [result] = await dbConn.query(
            'delete from mywebboard2_comments where id = ? and board_idx = ? and binary userid = binary ?',
            [commentId, idx, req.session.userid]);
        if (!result.affectedRows) return res.status(403).send('본인이 작성한 댓글만 삭제할 수 있습니다.');
        return res.redirect(303, '/board/view/' + idx + detailQuery(getPage(req.query.page), getSearch(req.query)) + '#comments');
    } catch (err) {
        console.error('댓글 삭제 오류:', err);
        return res.status(503).send('댓글 삭제 오류');
    }
});

//글 수정
router.route('/edit/:idx')
.all(requireOwner)
.get((req, res)=>{
    return res.render('edit', { row: req.boardRow });
})
.post(async (req, res)=>{
    let idx = req.params.idx;
    const {title, content} = req.body;
    if( !title || !content ) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
    }
    const dbConn = require('../db/dbConnect');
    try{
        let sql = 'update board set title = ?, content = ? where idx = ? and userid = ?';
        let [results] = await dbConn.query(sql, [title, content, idx, req.session.userid]);
        if (results.affectedRows === 0) {
            return res.status(403).send('수정할 수 있는 글이 없거나 내용이 변경되지 않았습니다.');
        }
        return res.redirect('/board/list');
    } catch(err) {
        console.error('업데이트 쿼리 실행 오류:', err);
        return res.render('edit_res', {error:true});
    }
});
// 글 삭제
router.route('/del/:idx')
.all(requireOwner)
.get((req, res)=>{
    return res.render('del');
})
.post(async (req, res)=>{
    let idx = req.params.idx;
    const dbConn = require('../db/dbConnect');
    try{
        let sql = 'delete from board where idx = ? and userid = ?';
        let [results] = await dbConn.query(sql, [idx, req.session.userid]);
        if (results.affectedRows === 0) {
            return res.status(403).send('삭제할 수 있는 글이 없습니다.');
        }
        return res.redirect('/board/list');
    } catch(err) {
        console.error('삭제 쿼리 실행 오류:', err);
        return res.render('del_res', {error:true});
    }
});

module.exports = router;
