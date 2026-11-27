# Call Infra Portal (`call-infra-portal`)

기존 데스크톱 도구 `C:\GCTI\ExtBatch` (v2.0.0)의 모든 기능을 웹 기반 통합 콜인프라 어드민 포탈로 이관·확장한 시스템입니다.

## 아키텍처
- **Frontend**: React + TypeScript + Vite (`frontend/`) → 정적 빌드(`dist/`)를 호스트 `nginx` (`https://<host>:9443`)에서 서빙 및 `/api/` 리버스 프록시
- **Backend**: Java 8 + Spring Boot 2.7.5 + Genesys Platform SDK 9.0.001.07 + PostgreSQL JDBC + Spring Security/JWT + Apache POI 5.2.5 (`backend/`) → `127.0.0.1:18090` (`systemd`: `call-infra-portal.service`)
- **Database**: `postgres:17-alpine` 컨테이너 (`call-infra-pg`, `127.0.0.1:5435->5432`, 볼륨 `/data/call-infra-portal/pgdata`)
- **초기 시드 데이터**: `seed/` (`cm_customers.json`, `dialplan_db.json`, `snapshots/*.json`) → 최초 기동 시 `DataSeeder`가 멱등적으로 PostgreSQL 적재 (`admin` 초기 계정 포함)

## 주요 기능
1. **내선 · CTI 프로비저닝**: Alcatel OXE `mgr -nodico -X/-x` 스크립트 검증·생성·원클릭 복사·`.sh` 다운로드 및 Genesys Config (`Agent DN`, `Place`, `Agent Login`, `ACD Position`) 사전 검색·생성·삭제, 고객사 `VQueue`/`IVR` on-demand 구성
2. **Person 관리**: 규칙·범위 / 엑셀 명단 붙여넣기 기반 Person 일괄 생성, Agent Login Pool 조회 및 자동/수동/직접 1:1 분배, 기존 Person 조회·수정·삭제
3. **선번장 · 센터 관리**: 조회(잠금) / 편집 모드 분리, `Ctrl+Z/Y/S` Undo/Redo/Save, 자동 백업 복원, 행 인라인 펼치기 및 연속 동일 셀 세로 병합, `AP URL` 링크, 4개 서브탭(`Dial-Plan`, `PRI·Entity`, `IP IVR·D.V.G`, `PBX 보드·110 Block`), 빈 번호 찾기, 신규 센터 추가 팝업, `.xlsx`(9시트)/`.csv`/`.json` 내보내기·가져오기
4. **통합 조회 · 정합성 감사**: Config + 선번장 DB 교차 검색 및 DN↔Place / Login↔ACD 정합성 감사
5. **Config 스냅샷 · 복구**: PostgreSQL 스냅샷 캡처·차이 비교(스냅샷 간 / `__LIVE__`)·Dry-Run 및 선택 복원
6. **운영 감사 로그**: 작업자·액션·대상·기간·키워드 기반 전체 작업 이력 조회 및 CSV 내보내기
7. **테마 · 보안**: 11종 테마(`Antigravity Light/Dark` 등), JWT 인증, ADMIN 사용자/비밀번호 관리

## 로컬 백엔드 빌드
```powershell
powershell -ExecutionPolicy Bypass -File C:\GCTI\CallInfraPortal\backend\build.ps1
```
