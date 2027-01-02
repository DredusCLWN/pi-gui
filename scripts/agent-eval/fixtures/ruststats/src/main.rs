fn main() {
    // Minimal hidden-check harness: `cargo run --quiet` prints the assertion results.
    let checks = ruststats::mean(&[2, 4, 6]) == Some(4.0)
        && ruststats::median(&[10, 20, 30, 40, 50]) == Some(30.0)
        && ruststats::median(&[7, 1, 3, 5]) == Some(4.0)
        && ruststats::median(&[1, 1]) == Some(1.0)
        && ruststats::median(&[-5, -1, -3]) == Some(-3.0);
    if checks {
        println!("T23 pass");
    } else {
        std::process::exit(1);
    }
}
