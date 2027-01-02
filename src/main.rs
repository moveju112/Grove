fn main() {
    limit_malloc_arenas();
    std::process::exit(grove::cli::run(std::env::args().skip(1).collect()));
}

/// glibc는 스레드마다 할당 구역을 나눠(코어당 최대 8개) 큰 조회가 여러 blocking 스레드에서 돌고 나면 빈 메모리를 구역마다 쥐고 있다.
/// 구역을 2개로 묶어 다시 쓰게 한다(측정: 대화 3,000개에서 목록·긴 대화를 동시에 읽은 뒤 RSS 86MB → 34MB, 소요 시간 동일).
/// 환경변수로 주면 Grove가 실행하는 CLI·셸까지 물려받으므로 이 프로세스에서만, 스레드를 만들기 전에 정한다.
#[cfg(all(target_os = "linux", target_env = "gnu"))]
fn limit_malloc_arenas() {
    // SAFETY: 다른 스레드가 없는 main 첫머리에서 정수 두 개만 넘긴다. 실패해도 기본 동작이 유지된다.
    unsafe { libc::mallopt(libc::M_ARENA_MAX, 2) };
}

#[cfg(not(all(target_os = "linux", target_env = "gnu")))]
fn limit_malloc_arenas() {}
