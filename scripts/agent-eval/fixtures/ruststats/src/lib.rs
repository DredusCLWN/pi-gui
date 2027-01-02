/// Basic statistics over integer samples.
pub fn median(values: &[i64]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    let mut sorted = values.to_vec();
    sorted.sort_unstable();
    Some(sorted[sorted.len() / 2] as f64)
}

pub fn mean(values: &[i64]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    let sum: i64 = values.iter().sum();
    Some(sum as f64 / values.len() as f64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn odd_median() {
        assert_eq!(median(&[5, 1, 3]), Some(3.0));
    }

    #[test]
    fn even_median_is_average_of_middle_pair() {
        assert_eq!(median(&[1, 2, 3, 4]), Some(2.5));
    }

    #[test]
    fn empty_is_none() {
        assert_eq!(median(&[]), None);
    }

    #[test]
    fn mean_of_values() {
        assert_eq!(mean(&[2, 4, 6]), Some(4.0));
    }
}
