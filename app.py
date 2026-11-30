from flask import Flask, render_template, request, jsonify

app = Flask(__name__)

# ==========================================================
# 임시 도서 데이터
# 실제 DB 대신 Python 리스트를 임시 데이터 저장소로 사용한다.
#
# loan_status:
#   available : 대출 가능
#   borrowed  : 대출 중
#
# placement_status (현재 실제 서가 상태):
#   placed        : 서가에 실제로 배치됨
#   not_on_shelf  : 대출 중이므로 현재 서가에 없음
#   unplaced      : 대출 가능하지만 아직 서가에 배치되지 않음
#   checking      : 등록된 위치 확인 필요
#
# 대출 상태와 현재 서가 상태는 별개로 관리한다. 대출 중인 도서는
# 서가 배치 완료로 표시하지 않고, 현재 서가에 없음으로 표시한다.
# ==========================================================
books = [
    {
        "id": 1, "title": "자료구조", "author": "홍길동",
        "call_number": "005.73 홍12ㅈ", "floor": 2, "shelf": "A01",
        "shelf_row": 3, "book_position": 7,
        "loan_status": "available", "placement_status": "placed", "side": "left"
    },
    {
        "id": 2, "title": "운영체제", "author": "김철수",
        "call_number": "005.43 김34ㅇ", "floor": 2, "shelf": None,
        "shelf_row": None, "book_position": None,
        "loan_status": "borrowed", "placement_status": "not_on_shelf", "side": None
    },
    {
        "id": 3, "title": "컴퓨터 네트워크", "author": "박영희",
        "call_number": "004.6 박21ㅋ", "floor": 2, "shelf": None,
        "shelf_row": None, "book_position": None,
        "loan_status": "available", "placement_status": "unplaced", "side": None
    },
    {
        "id": 4, "title": "데이터베이스", "author": "이민수",
        "call_number": "005.74 이45ㄷ", "floor": 2, "shelf": "B02",
        "shelf_row": 3, "book_position": 9,
        "loan_status": "available", "placement_status": "placed", "side": "right"
    },
    {
        "id": 5, "title": "파이썬 프로그래밍", "author": "최민수",
        "call_number": "005.13 최38ㅍ", "floor": 2, "shelf": "A03",
        "shelf_row": 1, "book_position": 14,
        "loan_status": "available", "placement_status": "placed", "side": "right"
    },
    {
        "id": 6, "title": "인공지능 개론", "author": "정수진",
        "call_number": "006.3 정56ㅇ", "floor": 2, "shelf": "B04",
        "shelf_row": 2, "book_position": 6,
        "loan_status": "available", "placement_status": "placed", "side": "left"
    },
    {
        "id": 7, "title": "컴퓨터 구조", "author": "김하늘",
        "call_number": "004.22 김92ㅋ", "floor": 2, "shelf": None,
        "shelf_row": None, "book_position": None,
        "loan_status": "borrowed", "placement_status": "not_on_shelf", "side": None
    },
    {
        "id": 8, "title": "클라우드 컴퓨팅", "author": "박지훈",
        "call_number": "004.36 박78ㅋ", "floor": 2, "shelf": None,
        "shelf_row": None, "book_position": None,
        "loan_status": "available", "placement_status": "unplaced", "side": None
    },
    {
        "id": 9, "title": "알고리즘 기초", "author": "장민호",
        "call_number": "005.1 장38ㅇ", "floor": 2, "shelf": "B05",
        "shelf_row": 2, "book_position": 18,
        "loan_status": "available", "placement_status": "placed", "side": "right"
    },
    {
        "id": 10, "title": "웹 프로그래밍", "author": "윤서연",
        "call_number": "005.13 윤54ㅇ", "floor": 2, "shelf": "B06",
        "shelf_row": 1, "book_position": 10,
        "loan_status": "available", "placement_status": "placed", "side": "left"
    },
    {
        "id": 11, "title": "자료 분석을 위한 파이썬", "author": "이수민",
        "call_number": "005.13 이56ㅈ", "floor": 2, "shelf": "A04",
        "shelf_row": 4, "book_position": 3,
        "loan_status": "available", "placement_status": "placed", "side": "left"
    },
    {
        "id": 12, "title": "신입생을 위한 도서관 이용법", "author": "김도윤",
        "call_number": "027 김24ㄷ", "floor": 2, "shelf": None,
        "shelf_row": None, "book_position": None,
        "loan_status": "available", "placement_status": "unplaced", "side": None
    },
    {
        "id": 13, "title": "자료 검색 실습", "author": "오서준",
        "call_number": "025.04 오54ㅈ", "floor": 2, "shelf": None,
        "shelf_row": None, "book_position": None,
        "loan_status": "available", "placement_status": "checking", "side": None
    }
]


@app.route("/")
def index():
    return render_template("index.html", initial_books=books)


@app.route("/books")
def all_books():
    """검색 초기화에 사용할 전체 예시 도서 목록을 반환한다."""
    return jsonify(books)


@app.route("/search")
def search():
    """도서명, 저자, 청구기호, 서가 번호 또는 상태를 검색한다."""
    query = request.args.get("q", "").strip().lower()
    if not query:
        return jsonify([])

    status_keywords = {
        "대출가능": lambda book: book["loan_status"] == "available",
        "대출 가능": lambda book: book["loan_status"] == "available",
        "대출중": lambda book: book["loan_status"] == "borrowed",
        "대출 중": lambda book: book["loan_status"] == "borrowed",
        "배치대기": lambda book: book["placement_status"] == "unplaced",
        "배치 대기": lambda book: book["placement_status"] == "unplaced",
        "위치확인": lambda book: book["placement_status"] == "checking",
        "위치 확인": lambda book: book["placement_status"] == "checking",
    }

    results = []
    for book in books:
        searchable_text = " ".join([
            str(book.get("title") or ""),
            str(book.get("author") or ""),
            str(book.get("call_number") or ""),
            str(book.get("shelf") or ""),
        ]).lower()
        matches_status = any(
            keyword in query and matcher(book)
            for keyword, matcher in status_keywords.items()
        )
        if query in searchable_text or matches_status:
            results.append(book)

    return jsonify(results)


@app.route("/book/<int:book_id>")
def book_detail(book_id):
    for book in books:
        if book["id"] == book_id:
            return jsonify(book)
    return jsonify({"error": "책을 찾을 수 없습니다."}), 404


if __name__ == "__main__":
    # 브라우저에서 http://127.0.0.1:5000 접속
    app.run(host="127.0.0.1", port=5000, debug=False)
