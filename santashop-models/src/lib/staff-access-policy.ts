//@ ensures \result <==> (owner || admin)
export function staffAdmin(owner: boolean, admin: boolean): boolean {
	return owner || admin;
}

//@ ensures \result <==> (owner || admin || checkIn)
export function staffCheckIn(owner: boolean, admin: boolean, checkIn: boolean): boolean {
	return staffAdmin(owner, admin) || checkIn;
}

//@ ensures \result <==> (owner || (admin && review))
export function staffReview(owner: boolean, admin: boolean, review: boolean): boolean {
	return owner || (admin && review);
}
